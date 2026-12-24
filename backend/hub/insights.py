"""Channel analysis: connected Instagram and YouTube accounts, or any public Instagram username (via Apify)."""
import re
import statistics
from collections import defaultdict
from datetime import datetime
from urllib.parse import urlparse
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


_DURATION = re.compile(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")


def _seconds(text: str) -> int:
    match = _DURATION.match(text or "")
    days, hours, minutes, seconds = (int(g or 0) for g in match.groups()) if match else (0, 0, 0, 0)
    return days * 86400 + hours * 3600 + minutes * 60 + seconds


def fetch_youtube(conn: dict) -> tuple[dict, list[dict], dict]:
    """The connected channel and its latest 50 uploads. Hidden counts stay None, never 0."""
    try:
        headers = {"Authorization": f"Bearer {oauth.access_token(conn)}"}
        with httpx.Client(timeout=30) as client:
            def get(path: str, **params) -> list[dict]:
                reply = client.get(f"https://www.googleapis.com/youtube/v3/{path}", params=params, headers=headers)
                data = reply.json()
                if "error" in data:
                    raise InsightError(data["error"].get("message", "YouTube refused the request."))
                return data.get("items", [])

            channel = next(iter(get("channels", part="snippet,statistics,contentDetails", id=conn["external_id"])), None)
            if not channel:
                raise InsightError("This YouTube channel was not found. Connect it again.")
            uploads = channel["contentDetails"]["relatedPlaylists"]["uploads"]
            try:
                ids = [i["contentDetails"]["videoId"] for i in
                       get("playlistItems", part="contentDetails", playlistId=uploads, maxResults=50)]
            except InsightError:
                ids = []  # a channel without uploads has no playlist
            videos = get("videos", part="snippet,statistics,contentDetails", id=",".join(ids), maxResults=50) if ids else []
    except (httpx.HTTPError, ValueError, KeyError, oauth.ConnectError) as exc:
        raise InsightError(str(exc) if isinstance(exc, oauth.ConnectError) else "Could not read this channel from YouTube.") from exc

    def count(stats: dict, key: str) -> int | None:
        return int(stats[key]) if key in stats else None

    posts = []
    for video in videos:
        stats, seconds = video.get("statistics", {}), _seconds(video["contentDetails"].get("duration", ""))
        posts.append({
            "type": "Up to 3 min" if 0 < seconds <= 180 else "3 to 10 min" if 0 < seconds <= 600 else "Over 10 min" if seconds else "Live",
            "caption": video["snippet"]["title"], "likes": count(stats, "likeCount"), "comments": count(stats, "commentCount"),
            "views": count(stats, "viewCount"), "timestamp": video["snippet"]["publishedAt"], "duration": seconds,
            "url": f"https://www.youtube.com/watch?v={video['id']}",
            "thumb": (video["snippet"].get("thumbnails", {}).get("medium") or {}).get("url", ""),
        })
    posts.sort(key=lambda p: p["timestamp"], reverse=True)
    stats = channel.get("statistics", {})
    return ({
        "platform": "youtube", "username": channel["snippet"].get("customUrl", "").lstrip("@") or channel["snippet"]["title"],
        "name": channel["snippet"]["title"], "bio": channel["snippet"].get("description", "")[:600],
        "followers": None if stats.get("hiddenSubscriberCount") else count(stats, "subscriberCount"),
        "total_posts": count(stats, "videoCount"), "total_views": count(stats, "viewCount"),
    }, posts, {})


def fetch(conn: dict) -> tuple[dict, list[dict], dict]:
    if conn["platform"] == "youtube":
        return fetch_youtube(conn)
    if conn["platform"] == "instagram":
        return fetch_connected(conn)
    raise InsightError("Analytics are available for Instagram and YouTube.")


THUMB_HOSTS = (".cdninstagram.com", ".fbcdn.net", "i.ytimg.com")


def thumbnail(url: str) -> tuple[bytes, str]:
    """Instagram's image servers refuse to be shown on other sites, so pictures pass through here."""
    parts = urlparse(url)
    if parts.scheme != "https" or parts.port or not (parts.hostname or "").endswith(THUMB_HOSTS):
        raise InsightError("That picture address is not allowed.")
    data = bytearray()
    try:
        with httpx.Client(timeout=15, follow_redirects=False) as client, client.stream("GET", url) as reply:
            mime = reply.headers.get("content-type", "").split(";")[0]
            if reply.status_code != 200 or mime not in ("image/jpeg", "image/png", "image/webp"):
                raise InsightError("Picture not available.")
            for chunk in reply.iter_bytes():
                data += chunk
                if len(data) > 5 * 1024 * 1024:
                    raise InsightError("Picture is too large.")
    except httpx.HTTPError as exc:
        raise InsightError("Picture not available.") from exc
    return bytes(data), mime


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


FORMATS = {"REEL": "Reel", "VIDEO": "Video", "IMAGE": "Photo", "CAROUSEL_ALBUM": "Carousel"}


def _recommendations(posts: list[dict], dated: list, followers: int, youtube: bool) -> list[dict]:
    """What to change first. Medians, so one viral post does not decide everything."""
    if not posts:
        return []
    unit, thing = ("views", "video") if youtube else ("interactions", "post")
    median = statistics.median([p["engagement"] for p in posts])
    now = datetime.now().astimezone()
    recent = [d for _, d in dated if (now - d).days < 30]
    per_week = round(len(recent) / (30 / 7), 1)
    idle = min((now - d).days for _, d in dated) if dated else None

    def groups(label) -> list[tuple[str, float]]:
        found: dict = defaultdict(list)
        for post, when in dated:
            found[label(post, when)].append(post["engagement"])
        return sorted(((k, statistics.median(v)) for k, v in found.items() if len(v) >= 2), key=lambda g: -g[1])

    formats, days, hours = (groups(f) for f in (
        lambda p, d: FORMATS.get(p["type"], p["type"]), lambda p, d: WEEKDAYS[d.weekday()], lambda p, d: f"{d.hour:02d}:00"))
    result = []

    def add(priority: str, title: str, text: str) -> None:
        result.append({"priority": priority, "title": title, "text": text})

    goal = 1 if youtube else 3
    if idle is not None and idle > (14 if youtube else 7):
        add("high", "Post again soon", f"The last {thing} was {idle} days ago. Regular posting keeps you in people's feeds.")
    elif per_week < goal:
        add("high", "Post more often", f"You post about {per_week} times a week. Aim for {'1-2' if youtube else '3-5'}"
            + (f", starting with {days[0][0]}." if days else "."))
    top = max(posts, key=lambda p: p["engagement"])
    if median and top["engagement"] >= 2 * median:
        add("high", f"Repeat your best {thing}", f"\"{top['caption'][:60] or 'Your top ' + thing}\" got {top['engagement'] / median:.1f}x your usual "
            f"{unit}. Make a follow-up on the same idea.")
    if len(formats) > 1 and formats[0][1] > formats[-1][1]:
        add("medium", f"{formats[0][0]} works best", f"Usually {formats[0][1]:,.0f} {unit}, against {formats[-1][1]:,.0f} for {formats[-1][0]}.")
    if not youtube and not any(p["type"] == "REEL" for p in posts):
        add("medium", "Start posting Reels", "There are no Reels in your recent posts. Reels reach people who don't follow you yet.")
    if days:
        add("low", f"Post on {days[0][0]}" + (f" around {hours[0][0]}" if hours else ""), f"That time has your highest usual {unit}.")
    tags = sum(len(HASHTAG_RE.findall(p["caption"])) for p in posts) / len(posts)
    if not youtube and tags > 10:
        add("low", "Use fewer hashtags", f"You use about {tags:.0f} per post. 3-6 specific ones work better.")
    if not youtube and followers and median / followers < 0.01:
        add("low", "Ask for comments", "End captions with a simple question and answer every comment in the first hour.")
    return result


def analyse(profile: dict, posts: list[dict], account: dict, tz: str = "Asia/Kolkata") -> dict:
    """On YouTube a post's strength is its views; on Instagram it is likes plus comments."""
    youtube = profile.get("platform") == "youtube"
    try:
        zone = ZoneInfo(tz)
    except Exception:
        zone = ZoneInfo("Asia/Kolkata")
    for post in posts:
        post["engagement"] = (post.get("views") or 0) if youtube else post["likes"] + post["comments"]
    dated = [(p, _when(p["timestamp"], zone)) for p in posts]
    dated = [(p, d) for p, d in dated if d]
    followers = profile.get("followers") or 0
    avg_engagement = _average([p["engagement"] for p in posts])
    rate = round(avg_engagement / followers * 100, 2) if followers and posts else 0
    if youtube:  # reactions per view, only where YouTube shows both counts
        rate = _average([(p["likes"] + p["comments"]) / p["views"] * 100 for p in posts
                         if p.get("views") and p["likes"] is not None and p["comments"] is not None])
    typical = statistics.median([p["engagement"] for p in posts]) if posts else 0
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
    if posts and not youtube:
        benchmark = "good" if rate >= 3 else "average" if rate >= 1 else "low"
        tips.append(f"Engagement rate is {rate}% per post ({benchmark}; 1-3% is typical).")
        if per_week < 3:
            tips.append(f"You post about {per_week} times a week. 3-5 posts a week usually grows faster.")
        if len(by_type) > 1:
            tips.append(f"{FORMATS.get(by_type[0]['label'], by_type[0]['label'])} posts do best (avg {by_type[0]['avg']} interactions). Make more of them.")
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
            "posts_analysed": len(posts), "engagement_rate": rate, "avg_likes": _average([p["likes"] for p in posts if p["likes"] is not None]),
            "avg_comments": _average([p["comments"] for p in posts if p["comments"] is not None]), "posts_per_week": per_week,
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
        "platform": "youtube" if youtube else "instagram",
        "recommendations": _recommendations(posts, dated, followers, youtube),
        "posts": [{
            "title": p["caption"][:200], "kind": p["type"], "publishedAt": p["timestamp"], "url": p.get("url", ""), "thumb": p.get("thumb", ""),
            "views": p.get("views"), "likes": p["likes"], "comments": p["comments"], "duration": p.get("duration"),
            "interactions": p["engagement"] if not youtube else None,
            "multiplier": round(p["engagement"] / typical, 1) if typical else None,
        } for p in posts],
    }
