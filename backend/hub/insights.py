"""Instagram analysis: connected accounts (official insights) or any public username (via Apify)."""
import re
from collections import defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo

import httpx

from hub import oauth
from hub.integrations import get_config

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
USERNAME_RE = re.compile(r"^[A-Za-z0-9._]{1,30}$")
HASHTAG_RE = re.compile(r"#(\w+)", re.U)


class InsightError(Exception):
    pass


def apify_token() -> str:
    from services.apify_service import get_apify_token

    return get_config("apify").get("api_token") or get_apify_token()


def fetch_connected(conn: dict) -> tuple[dict, list[dict], dict]:
    """Profile, recent posts and account insights for an account connected with OAuth."""
    ig, token = conn["external_id"], conn["secrets"]["access_token"]
    with httpx.Client(timeout=30) as client:
        def get(path: str, **params):
            data = client.get(f"{oauth.instagram_graph(conn)}/{path}", params={**params, "access_token": token}).json()
            if "error" in data:
                raise InsightError(data["error"].get("message", "Instagram refused the request."))
            return data

        profile = get(ig, fields="username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url")
        media = get(f"{ig}/media", limit=50,
                    fields="id,caption,media_type,media_product_type,timestamp,like_count,comments_count,permalink,thumbnail_url,media_url")
        posts = []
        for index, item in enumerate(media.get("data", [])):
            post = {
                "type": "REEL" if item.get("media_product_type") == "REELS" else item.get("media_type", "IMAGE"),
                "caption": item.get("caption", ""), "likes": item.get("like_count", 0),
                "comments": item.get("comments_count", 0), "timestamp": item.get("timestamp", ""),
                "url": item.get("permalink", ""), "thumb": item.get("thumbnail_url") or item.get("media_url", ""),
            }
            if index < 25:  # per-post insights cost one request each
                try:
                    for metric in get(f"{item['id']}/insights", metric="reach,saved,shares,views").get("data", []):
                        post[metric["name"]] = metric["values"][0]["value"]
                except (InsightError, KeyError, IndexError):
                    pass
            posts.append(post)
        account: dict = {}
        try:
            since = int(datetime.now().timestamp()) - 28 * 86400
            totals = get(f"{ig}/insights", metric="reach,profile_views,accounts_engaged,total_interactions",
                         period="day", metric_type="total_value", since=since, until=int(datetime.now().timestamp()))
            account["last_28_days"] = {m["name"]: m.get("total_value", {}).get("value") for m in totals.get("data", [])}
        except InsightError as exc:
            account["note"] = str(exc)
        for breakdown in ("age", "gender", "city", "country"):
            try:
                data = get(f"{ig}/insights", metric="follower_demographics", period="lifetime",
                           metric_type="total_value", breakdown=breakdown)
                results = data["data"][0]["total_value"]["breakdowns"][0]["results"]
                account.setdefault("audience", {})[breakdown] = sorted(
                    ({"label": r["dimension_values"][0], "value": r["value"]} for r in results),
                    key=lambda r: -r["value"])[:8]
            except (InsightError, KeyError, IndexError):
                pass  # Instagram hides demographics for small accounts
    return ({
        "username": profile.get("username"), "name": profile.get("name"), "bio": profile.get("biography", ""),
        "website": profile.get("website", ""), "followers": profile.get("followers_count", 0),
        "following": profile.get("follows_count", 0), "total_posts": profile.get("media_count", 0),
        "picture": profile.get("profile_picture_url", ""),
    }, posts, account)


def fetch_public(username: str) -> tuple[dict, list[dict], dict]:
    """Public profile data only, scraped through the admin's Apify account."""
    token = apify_token()
    if not token:
        raise InsightError("Public profile analysis is off: the admin has to add an Apify token (Integrations).")
    with httpx.Client(timeout=180) as client:
        response = client.post(
            "https://api.apify.com/v2/acts/apify~instagram-profile-scraper/run-sync-get-dataset-items",
            headers={"Authorization": f"Bearer {token}"}, json={"usernames": [username]})
    if response.status_code >= 400:
        raise InsightError(f"Apify refused the request ({response.status_code}). Check the token and its credit.")
    items = response.json()
    if not items or items[0].get("error") or "followersCount" not in items[0]:
        raise InsightError("Profile not found.")
    data = items[0]
    posts = [{
        "type": {"Video": "REEL", "Sidecar": "CAROUSEL_ALBUM"}.get(p.get("type"), "IMAGE"),
        "caption": p.get("caption") or "", "likes": max(p.get("likesCount") or 0, 0),
        "comments": p.get("commentsCount") or 0, "views": p.get("videoViewCount"),
        "timestamp": p.get("timestamp", ""), "url": p.get("url", ""), "thumb": "",
    } for p in data.get("latestPosts", [])]
    profile = {
        "username": data.get("username"), "name": data.get("fullName"), "bio": data.get("biography", ""),
        "website": data.get("externalUrl", ""), "followers": data.get("followersCount", 0),
        "following": data.get("followsCount", 0), "total_posts": data.get("postsCount", 0), "picture": "",
        "verified": data.get("verified"), "private": data.get("private"),
    }
    return profile, posts, {}


def _when(text: str, zone: ZoneInfo) -> datetime | None:
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00").replace("+0000", "+00:00")).astimezone(zone)
    except ValueError:
        return None


def _average(values: list) -> float:
    return round(sum(values) / len(values), 1) if values else 0


def _grouped(pairs: list[tuple[str, int]]) -> list[dict]:
    groups: dict[str, list[int]] = defaultdict(list)
    for label, value in pairs:
        groups[label].append(value)
    return sorted(({"label": k, "posts": len(v), "avg": _average(v)} for k, v in groups.items()), key=lambda g: -g["avg"])


def analyse(profile: dict, posts: list[dict], account: dict, tz: str = "Asia/Kolkata") -> dict:
    try:
        zone = ZoneInfo(tz)
    except Exception:
        zone = ZoneInfo("Asia/Kolkata")
    for post in posts:
        post["engagement"] = post["likes"] + post["comments"]
    dated = [(p, _when(p["timestamp"], zone)) for p in posts]
    dated = [(p, d) for p, d in dated if d]
    followers = profile.get("followers") or 0
    avg_engagement = _average([p["engagement"] for p in posts])
    rate = round(avg_engagement / followers * 100, 2) if followers and posts else 0
    per_week = 0
    if len(dated) > 1:
        span = (max(d for _, d in dated) - min(d for _, d in dated)).total_seconds() / 604800
        per_week = round(len(dated) / max(span, 1), 1)

    hashtags = _grouped([(f"#{tag.lower()}", p["engagement"]) for p in posts for tag in set(HASHTAG_RE.findall(p["caption"]))])
    lengths = _grouped([("short (under 100)" if len(p["caption"]) < 100 else
                         "medium (100-500)" if len(p["caption"]) < 500 else "long (500+)", p["engagement"]) for p in posts])
    by_type = _grouped([(p["type"], p["engagement"]) for p in posts])
    by_day = _grouped([(WEEKDAYS[d.weekday()], p["engagement"]) for p, d in dated])
    by_hour = _grouped([(f"{d.hour:02d}:00", p["engagement"]) for p, d in dated])

    tips = []
    if posts:
        benchmark = "good" if rate >= 3 else "average" if rate >= 1 else "low"
        tips.append(f"Engagement rate is {rate}% per post ({benchmark}; 1-3% is typical).")
        if per_week < 3:
            tips.append(f"You post about {per_week} times a week. 3-5 posts a week usually grows faster.")
        if len(by_type) > 1:
            tips.append(f"{by_type[0]['label']} posts do best (avg {by_type[0]['avg']} interactions). Make more of them.")
        if by_day:
            tips.append(f"Best day so far: {by_day[0]['label']}; best hour: {by_hour[0]['label']}.")
        repeated = [h for h in hashtags if h["posts"] > 1]
        if repeated:
            tips.append("Hashtags that work for you: " + ", ".join(h["label"] for h in repeated[:5]) + ".")
        if not any("?" in p["caption"] for p in posts[:12]):
            tips.append("Recent captions ask no questions. A question invites comments.")
    ranked = sorted(posts, key=lambda p: -p["engagement"])
    return {
        "profile": profile,
        "summary": {
            "posts_analysed": len(posts), "engagement_rate": rate, "avg_likes": _average([p["likes"] for p in posts]),
            "avg_comments": _average([p["comments"] for p in posts]), "posts_per_week": per_week,
            "avg_views": _average([p["views"] for p in posts if p.get("views")]),
            "avg_reach": _average([p["reach"] for p in posts if p.get("reach")]),
            "total_saves": sum(p.get("saved") or 0 for p in posts),
            "total_shares": sum(p.get("shares") or 0 for p in posts),
        },
        "by_type": by_type, "by_day": by_day, "by_hour": by_hour[:8], "caption_length": lengths,
        "hashtags": hashtags[:15], "top_posts": ranked[:5], "weak_posts": ranked[5:][-3:], "tips": tips,
        "timeline": [{"date": d.strftime("%d %b"), "engagement": p["engagement"]}
                     for p, d in sorted(dated, key=lambda x: x[1])][-30:],
        "account": account,
    }
