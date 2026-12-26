"""Browse and download from Google Drive, OneDrive and S3-compatible storage."""
import ipaddress
import socket
from urllib.parse import quote, urlparse

import httpx

from hub import media, oauth

DRIVE = "https://www.googleapis.com/drive/v3/files"
ONEDRIVE = "https://graph.microsoft.com/v1.0/me/drive"


def assert_public_https(url: str) -> None:
    """S3 endpoints are user supplied: refuse anything that resolves inside our network."""
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise oauth.ConnectError("The S3 endpoint must be a public https:// address.")
    try:
        addresses = socket.getaddrinfo(parsed.hostname, parsed.port or 443)
    except socket.gaierror as exc:
        raise oauth.ConnectError("The S3 endpoint could not be resolved.") from exc
    if any(not ipaddress.ip_address(a[4][0]).is_global for a in addresses):
        raise oauth.ConnectError("The S3 endpoint must be a public https:// address.")


def s3_client(secrets: dict):
    import boto3
    from botocore.config import Config

    if secrets.get("endpoint"):
        assert_public_https(secrets["endpoint"])
    return boto3.client(
        "s3", aws_access_key_id=secrets["access_key"], aws_secret_access_key=secrets["secret_key"],
        region_name=secrets.get("region") or None, endpoint_url=secrets.get("endpoint") or None,
        config=Config(connect_timeout=10, read_timeout=60, retries={"max_attempts": 2}),
    )


def _is_media(name: str) -> bool:
    return name.lower().endswith(tuple(media.EXTENSIONS))


def list_folder(conn: dict, folder: str = "", include_text: bool = False) -> list[dict]:
    """Folders first, then supported media files (and .txt scripts when asked). `id` is what download/browse accept."""
    platform = conn["platform"]
    items: list[dict] = []
    if platform == "s3":
        page = s3_client(conn["secrets"]).list_objects_v2(
            Bucket=conn["secrets"]["bucket"], Prefix=folder, Delimiter="/", MaxKeys=500)
        items += [{"id": p["Prefix"], "name": p["Prefix"][len(folder):].rstrip("/"), "folder": True}
                  for p in page.get("CommonPrefixes", [])]
        items += [{"id": o["Key"], "name": o["Key"][len(folder):], "folder": False, "size": o["Size"],
                   "modified": o["LastModified"].isoformat()}
                  for o in page.get("Contents", []) if o["Key"] != folder]
    else:
        headers = {"Authorization": f"Bearer {oauth.access_token(conn)}"}
        with httpx.Client(timeout=30) as client:
            if platform == "gdrive":
                parent = folder or "root"
                if not parent.replace("-", "").replace("_", "").isalnum():
                    raise oauth.ConnectError("Invalid folder.")
                if folder or not conn["secrets"].get("picked_only"):
                    query = f"'{parent}' in parents and trashed = false"
                else:  # drive.file: Google only returns what the user picked, wherever it sits in their Drive
                    query = "trashed = false"
                data = oauth._check(client.get(DRIVE, headers=headers, params={
                    "q": query, "pageSize": 500,
                    "orderBy": "folder,createdTime", "fields": "files(id,name,mimeType,size,createdTime)"}))
                items = [{"id": f["id"], "name": f["name"], "size": int(f.get("size", 0)),
                          "folder": f["mimeType"] == "application/vnd.google-apps.folder",
                          "modified": f.get("createdTime")} for f in data.get("files", [])]
            else:
                url = f"{ONEDRIVE}/items/{quote(folder, safe='!')}/children" if folder else f"{ONEDRIVE}/root/children"
                data = oauth._check(client.get(url, headers=headers, params={"$top": 500}))
                items = [{"id": f["id"], "name": f["name"], "size": f.get("size", 0), "folder": "folder" in f,
                          "modified": f.get("createdDateTime")} for f in data.get("value", [])]
    items = [i for i in items if i["folder"] or _is_media(i["name"]) or (include_text and i["name"].lower().endswith(".txt"))]
    return sorted(items, key=lambda i: (not i["folder"], i.get("modified") or "", i["name"]))


def read_text(conn: dict, file_id: str, limit: int = 60_000) -> str:
    """A small text file (a video script) read straight into memory, never stored."""
    platform = conn["platform"]
    if platform == "s3":
        body = s3_client(conn["secrets"]).get_object(Bucket=conn["secrets"]["bucket"], Key=file_id)["Body"].read(limit)
    else:
        headers = {"Authorization": f"Bearer {oauth.access_token(conn)}"}
        url = (f"{DRIVE}/{quote(file_id, safe='')}?alt=media" if platform == "gdrive"
               else f"{ONEDRIVE}/items/{quote(file_id, safe='!')}/content")
        with httpx.Client(timeout=30, follow_redirects=True) as client, client.stream("GET", url, headers=headers) as response:
            if response.status_code >= 400:
                raise oauth.ConnectError(f"Could not read the script ({response.status_code}).")
            body = b""
            for chunk in response.iter_bytes(16384):
                body += chunk
                if len(body) >= limit:
                    break
    return body[:limit].decode("utf-8", errors="replace").replace("\ufeff", "").strip()


def picker_session(conn: dict) -> dict:
    """What the owner's browser needs to open Google Picker for their own Drive login."""
    from hub.integrations import get_config

    config = get_config("google")
    if not (config.get("picker_key") and config.get("project_number")):
        raise oauth.ConnectError("The admin has to add the Google Picker key and project number (Admin, Integrations, Google).")
    return {"token": oauth.access_token(conn), "key": config["picker_key"], "app_id": config["project_number"]}


def download(conn: dict, file_id: str, owner_id: str) -> dict:
    """Stream one cloud file into the user's media library."""
    platform = conn["platform"]
    if platform == "s3":
        obj = s3_client(conn["secrets"]).get_object(Bucket=conn["secrets"]["bucket"], Key=file_id)
        return media.store(owner_id, file_id.rsplit("/", 1)[-1], obj["Body"].iter_chunks(1024 * 1024))
    headers = {"Authorization": f"Bearer {oauth.access_token(conn)}"}
    base = f"{DRIVE}/{quote(file_id, safe='')}" if platform == "gdrive" else f"{ONEDRIVE}/items/{quote(file_id, safe='!')}"
    with httpx.Client(timeout=120, follow_redirects=True) as client:
        meta = oauth._check(client.get(base, headers=headers))
        url = f"{base}?alt=media" if platform == "gdrive" else f"{base}/content"
        with client.stream("GET", url, headers=headers) as response:
            if response.status_code >= 400:
                raise oauth.ConnectError(f"Cloud download failed ({response.status_code}).")
            return media.store(owner_id, meta["name"], response.iter_bytes(1024 * 1024))
