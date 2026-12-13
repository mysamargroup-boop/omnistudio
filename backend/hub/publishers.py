"""Real platform publishing. Each function returns the platform's post id or raises."""
import time
import uuid
from pathlib import Path

import httpx

from hub import media, oauth

GRAPH_VIDEO = "https://graph-video.facebook.com/v23.0"


class PublishError(Exception):
    pass


def _check(response: httpx.Response) -> dict:
    try:
        data = response.json() if response.content else {}
    except ValueError:
        data = {}
    if response.status_code >= 400:
        error = data.get("error")
        detail = (error.get("error_user_msg") or error.get("message")) if isinstance(error, dict) else data.get("message")
        raise PublishError(detail or f"HTTP {response.status_code}: {response.text[:200]}")
    return data


def _file_chunks(path: Path):
    with open(path, "rb") as handle:
        while chunk := handle.read(1024 * 1024):
            yield chunk


def youtube(conn, client, title, text, file, is_video, options) -> str:
    if not file or not is_video:
        raise PublishError("YouTube needs a video file.")
    token = oauth.access_token(conn)
    size = str(file.stat().st_size)
    session = client.post(
        "https://www.googleapis.com/upload/youtube/v3/videos",
        params={"uploadType": "resumable", "part": "snippet,status"},
        headers={"Authorization": f"Bearer {token}", "X-Upload-Content-Type": "video/*",
                 "X-Upload-Content-Length": size},
        json={"snippet": {"title": (title or text or file.stem)[:100], "description": text[:5000]},
              "status": {"privacyStatus": options.get("youtube_privacy", "public"),
                         "selfDeclaredMadeForKids": False}})
    _check(session)
    done = client.put(session.headers["Location"], content=_file_chunks(file),
                      headers={"Authorization": f"Bearer {token}", "Content-Length": size, "Content-Type": "video/*"})
    return _check(done)["id"]


def facebook(conn, client, title, text, file, is_video, options) -> str:
    page, token = conn["external_id"], conn["secrets"]["access_token"]
    if not file:
        return _check(client.post(f"{oauth.GRAPH}/{page}/feed", data={"message": text, "access_token": token}))["id"]
    with open(file, "rb") as handle:
        if is_video:
            data = _check(client.post(f"{GRAPH_VIDEO}/{page}/videos", files={"source": (file.name, handle)},
                                      data={"title": title[:100], "description": text, "access_token": token}))
        else:
            data = _check(client.post(f"{oauth.GRAPH}/{page}/photos", files={"source": (file.name, handle)},
                                      data={"caption": text, "access_token": token}))
    return data.get("post_id") or data["id"]


def _jpeg_copy(file: Path) -> Path:
    """Instagram only accepts JPEG photos."""
    from PIL import Image

    if file.suffix.lower() in (".jpg", ".jpeg"):
        return file
    target = file.with_name(f"{file.stem}_{uuid.uuid4().hex[:6]}.jpg")
    with Image.open(file) as image:
        image.convert("RGB").save(target, "JPEG", quality=92)
    return target


def instagram(conn, client, title, text, file, is_video, options) -> str:
    if not file:
        raise PublishError("Instagram needs a photo or video.")
    account, token = conn["external_id"], conn["secrets"]["access_token"]
    body = {"caption": text[:2200], "access_token": token}
    if is_video:
        body.update(media_type="REELS", video_url=media.public_link(file))
    else:
        body.update(image_url=media.public_link(_jpeg_copy(file)))
    creation = _check(client.post(f"{oauth.GRAPH}/{account}/media", data=body))["id"]
    for _ in range(90):  # Instagram processes video asynchronously
        state = _check(client.get(f"{oauth.GRAPH}/{creation}",
                                  params={"fields": "status_code,status", "access_token": token}))
        if state.get("status_code") == "FINISHED":
            break
        if state.get("status_code") in ("ERROR", "EXPIRED"):
            raise PublishError(f"Instagram could not process the media: {state.get('status', '')}")
        time.sleep(5)
    else:
        raise PublishError("Instagram is still processing the video; try again later.")
    return _check(client.post(f"{oauth.GRAPH}/{account}/media_publish",
                              data={"creation_id": creation, "access_token": token}))["id"]


def linkedin(conn, client, title, text, file, is_video, options) -> str:
    author = f"urn:li:person:{conn['external_id']}"
    headers = {"Authorization": f"Bearer {oauth.access_token(conn)}", "X-Restli-Protocol-Version": "2.0.0"}
    share = {"shareCommentary": {"text": text[:3000]}, "shareMediaCategory": "NONE"}
    if file:
        kind = "video" if is_video else "image"
        registered = _check(client.post("https://api.linkedin.com/v2/assets?action=registerUpload", headers=headers, json={
            "registerUploadRequest": {
                "recipes": [f"urn:li:digitalmediaRecipe:feedshare-{kind}"], "owner": author,
                "serviceRelationships": [{"relationshipType": "OWNER", "identifier": "urn:li:userGeneratedContent"}]}}))
        value = registered["value"]
        upload_url = value["uploadMechanism"]["com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"]["uploadUrl"]
        _check(client.put(upload_url, content=_file_chunks(file), headers={
            "Authorization": headers["Authorization"], "Content-Length": str(file.stat().st_size)}))
        share.update(shareMediaCategory=kind.upper(),
                     media=[{"status": "READY", "media": value["asset"], "title": {"text": (title or file.stem)[:200]}}])
    response = client.post("https://api.linkedin.com/v2/ugcPosts", headers=headers, json={
        "author": author, "lifecycleState": "PUBLISHED",
        "specificContent": {"com.linkedin.ugc.ShareContent": share},
        "visibility": {"com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC"}})
    data = _check(response)
    return data.get("id") or response.headers.get("x-restli-id", "")


PUBLISHERS = {"youtube": youtube, "facebook": facebook, "instagram": instagram, "linkedin": linkedin}


def publish(conn: dict, title: str, text: str, file: Path | None, is_video: bool, options: dict) -> str:
    with httpx.Client(timeout=httpx.Timeout(600, connect=20)) as client:
        return PUBLISHERS[conn["platform"]](conn, client, title or "", text or "", file, is_video, options or {})
