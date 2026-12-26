"""WhatsApp Business numbers: one-click connect, sending, and storing what people write.

Every number belongs to one OmniStudio user. A user may connect many numbers, for example one per client.
The thinking happens in wa_agent.py; this file only talks to Meta and to the database.
"""
import json
import logging
import re
import secrets
import time
import uuid
from urllib.parse import urlparse

import httpx

from hub import connections, media
from hub.db import row, rows, run
from hub.integrations import get_config, is_configured
from hub.permissions import allows, effective_permissions
from hub.users import get_user

logger = logging.getLogger("omnistudio.whatsapp")

API_VERSION = "v27.0"
GRAPH = f"https://graph.facebook.com/{API_VERSION}"
WINDOW = 24 * 3600  # WhatsApp allows free-form replies for 24 hours after the person's last message
LINK_CODE_TTL = 15 * 60
MAX_DOWNLOAD = 100 * 1024 * 1024
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
LINK_RE = re.compile(r"^\s*LINK[\s-]+([A-Z0-9]{8})\s*$", re.I)
USER_LINK_RE = re.compile(r"^\s*OMNI[\s-]+([A-Z0-9]{8})\s*$", re.I)
STOP_WORDS = {"stop", "unsubscribe"}
EXTENSIONS = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "video/mp4": ".mp4",
              "video/quicktime": ".mov"}


class WhatsAppError(Exception):
    pass


def call(method: str, path: str, token: str = "", **kwargs) -> dict:
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    try:
        with httpx.Client(timeout=30) as client:
            response = client.request(method, f"{GRAPH}/{path}", headers=headers, **kwargs)
        data = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise WhatsAppError(f"Could not reach WhatsApp ({type(exc).__name__}). Try again.") from exc
    if response.status_code >= 400 or "error" in data:
        error = data.get("error") or {}
        detail = (error.get("error_data") or {}).get("details") or error.get("message") or response.status_code
        raise WhatsAppError(f"WhatsApp said: {str(detail)[:300]}")
    return data


# ---------------------------------------------------------------- connecting a number
def setup() -> dict:
    """What the browser needs to open Meta's signup window. The secret never leaves the server."""
    config = get_config("whatsapp")
    ready = is_configured("whatsapp")
    return {"available": ready, "app_id": config.get("client_id", "") if ready else "",
            "config_id": config.get("config_id", "") if ready else "", "api_version": API_VERSION}


def connect_with_code(owner_id: str, code: str, waba_id: str, phone_id: str, coexist: bool) -> dict:
    """Finish the one-click signup. The IDs come from the browser, so they are checked with the new token."""
    if not is_configured("whatsapp"):
        raise WhatsAppError("The admin has not set up WhatsApp yet (Admin, Integrations).")
    config = get_config("whatsapp")
    token = call("GET", "oauth/access_token", params={
        "client_id": config["client_id"], "client_secret": config["client_secret"], "code": code})
    expires_at = time.time() + token["expires_in"] if token.get("expires_in") else None
    return connect(owner_id, token["access_token"], waba_id, phone_id, coexist, expires_at)


def connect(owner_id: str, token: str, waba_id: str, phone_id: str, coexist: bool, expires_at: float | None = None) -> dict:
    if not waba_id.isdigit() or (phone_id and not phone_id.isdigit()):
        raise WhatsAppError("WhatsApp did not return a valid account. Please connect again.")
    numbers = call("GET", f"{waba_id}/phone_numbers", token, params={
        "fields": "id,display_phone_number,verified_name,is_on_biz_app,platform_type"}).get("data", [])
    if phone_id:
        number = next((n for n in numbers if n["id"] == phone_id), None)
    else:  # numbers shared with the Business app come back without an id
        on_app = [n for n in numbers if n.get("is_on_biz_app")] or numbers
        number = on_app[0] if len(on_app) == 1 else None
    if not number:
        raise WhatsAppError("That number was not found on this WhatsApp account. Please connect again.")
    taken = row("SELECT owner_id FROM connections WHERE platform = 'whatsapp' AND external_id = ?", (number["id"],))
    if taken and taken["owner_id"] != owner_id:
        raise WhatsAppError("This number is already connected to another OmniStudio account. Disconnect it there first.")

    call("POST", f"{waba_id}/subscribed_apps", token)
    pin = f"{secrets.randbelow(10**6):06d}"
    problem = ""
    if not coexist and not number.get("is_on_biz_app") and number.get("platform_type") != "CLOUD_API":
        try:
            _register(number["id"], token, pin)
        except WhatsAppError as exc:  # usually an old two-step PIN; the user can type it
            pin, problem = "", str(exc)
    name = f"{number.get('verified_name') or 'WhatsApp'} ({number.get('display_phone_number', number['id'])})"
    conn_id = connections.save(owner_id, "whatsapp", number["id"], name, {
        "access_token": token, "waba_id": waba_id, "pin": pin, "phone": number.get("display_phone_number", ""),
        "coexist": coexist}, expires_at)
    run("INSERT OR IGNORE INTO wa_agents (conn_id, owner_id) VALUES (?, ?)", (conn_id, owner_id))
    if problem:
        run("UPDATE connections SET status = 'needs_pin' WHERE id = ?", (conn_id,))
    return {"id": conn_id, "name": name, "needs_pin": bool(problem), "problem": problem}


def _register(phone_id: str, token: str, pin: str) -> None:
    call("POST", f"{phone_id}/register", token, json={"messaging_product": "whatsapp", "pin": pin})


def finish_with_pin(conn: dict, pin: str) -> None:
    _register(conn["external_id"], conn["secrets"]["access_token"], pin)
    connections.update_secrets(conn["id"], {**conn["secrets"], "pin": pin}, conn["expires_at"])
    run("UPDATE connections SET status = 'connected' WHERE id = ?", (conn["id"],))


def remove(conn: dict) -> None:
    """Disconnect and delete everything stored about the number's chats."""
    others = [connections.get(c["id"], c["owner_id"]) for c in rows(
        "SELECT id, owner_id FROM connections WHERE platform = 'whatsapp' AND id != ?", (conn["id"],))]
    waba_id = conn["secrets"].get("waba_id")
    if waba_id and not any(o["secrets"].get("waba_id") == waba_id for o in others):
        try:
            call("DELETE", f"{waba_id}/subscribed_apps", conn["secrets"]["access_token"])
        except WhatsAppError as exc:
            logger.info("Unsubscribe skipped: %s", exc)
    forget(conn["id"])
    connections.delete(conn["id"], conn["owner_id"])


def forget(conn_id: str) -> None:
    for table in ("wa_messages", "wa_pending"):
        run(f"DELETE FROM {table} WHERE chat_id IN (SELECT id FROM wa_chats WHERE conn_id = ?)", (conn_id,))
    for table in ("wa_chats", "wa_managers", "wa_agents"):
        run(f"DELETE FROM {table} WHERE conn_id = ?", (conn_id,))


def by_phone_id(phone_id: str) -> dict | None:
    found = row("SELECT id, owner_id FROM connections WHERE platform = 'whatsapp' AND external_id = ?", (phone_id,))
    return connections.get(found["id"], found["owner_id"]) if found else None


def owner_identity(owner_id: str) -> dict | None:
    """The number's owner, as the rest of the app sees a signed-in user. None when access was withdrawn."""
    user = get_user(owner_id)
    if not user or user["status"] != "active":
        return None
    granted = effective_permissions(user)
    if not allows(granted, "whatsapp.agent"):
        return None
    return {"user_id": user["id"], "email": user["email"], "permissions": granted}


def user_identity(user_id: str) -> dict | None:
    """A user chatting with the shared OmniStudio number about their own accounts."""
    user = get_user(user_id)
    if not user or user["status"] != "active":
        return None
    granted = effective_permissions(user)
    if not allows(granted, "social.publish"):
        return None
    return {"user_id": user["id"], "email": user["email"], "permissions": granted}


# ---------------------------------------------------------------- the shared OmniStudio number
def platform_conn() -> dict | None:
    """The one number (chosen by the admin) that every user chats with. Each user's chat is their own."""
    found = row("SELECT c.id, c.owner_id FROM connections c JOIN wa_agents a ON a.conn_id = c.id "
                "WHERE a.platform = 1 AND c.platform = 'whatsapp' AND c.status = 'connected' LIMIT 1")
    return connections.get(found["id"], found["owner_id"]) if found else None


def is_platform(conn: dict) -> bool:
    return bool(row("SELECT 1 AS x FROM wa_agents WHERE conn_id = ? AND platform = 1", (conn["id"],)))


def linked_user(chat: dict) -> str | None:
    """The OmniStudio user behind a chat on the shared number, if they linked this WhatsApp."""
    if not row("SELECT 1 AS x FROM wa_agents WHERE conn_id = ? AND platform = 1", (chat["conn_id"],)):
        return None
    found = row("SELECT user_id FROM wa_links WHERE contact IN (?, ?)", (chat["contact"], chat["wa_user_id"] or chat["contact"]))
    return found["user_id"] if found else None


def user_chat(user_id: str) -> tuple[dict, dict] | None:
    """(number, chat) to reach a user on the shared number."""
    conn, link = platform_conn(), row("SELECT contact FROM wa_links WHERE user_id = ?", (user_id,))
    if not conn or not link:
        return None
    return conn, _chat_for(conn, link["contact"] if link["contact"].isdigit() else "",
                           "" if link["contact"].isdigit() else link["contact"], "")


def new_user_code(user_id: str) -> dict:
    conn = platform_conn()
    if not conn:
        raise WhatsAppError("The admin has not chosen the OmniStudio WhatsApp number yet.")
    code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
    run("DELETE FROM wa_user_codes WHERE user_id = ? OR expires_at < ?", (user_id, time.time()))
    run("INSERT INTO wa_user_codes (code, user_id, expires_at) VALUES (?, ?, ?)", (code, user_id, time.time() + LINK_CODE_TTL))
    digits = re.sub(r"\D", "", conn["secrets"].get("phone", ""))
    return {"code": f"OMNI {code}", "link": f"https://wa.me/{digits}?text=OMNI%20{code}" if digits else "",
            "minutes": LINK_CODE_TTL // 60, "number": conn["secrets"].get("phone", "")}


def _try_user_link(conn: dict, chat: dict, text: str) -> bool:
    match = USER_LINK_RE.match(text)
    if not match or not is_platform(conn):
        return False
    code = row("SELECT * FROM wa_user_codes WHERE code = ? AND expires_at > ?", (match.group(1).upper(), time.time()))
    if not code or not run("DELETE FROM wa_user_codes WHERE code = ?", (code["code"],)):  # single use
        send_text(conn, chat, "This code is not valid any more. Create a new one in OmniStudio, Social Hub, Drive videos.", "system")
        return True
    other = row("SELECT user_id FROM wa_links WHERE contact = ?", (chat["contact"],))
    if other and other["user_id"] != code["user_id"]:
        send_text(conn, chat, "This WhatsApp is already linked to another OmniStudio account. Unlink it there first.", "system")
        return True
    run("DELETE FROM wa_links WHERE user_id = ?", (code["user_id"],))
    run("INSERT INTO wa_links (user_id, contact, linked_at) VALUES (?, ?, ?)", (code["user_id"], chat["contact"], time.time()))
    send_text(conn, chat, "Linked. When new videos arrive in your Drive folder I will message you here with a title, "
              "caption and description. You can also ask me \"what can you do?\" at any time.", "system")
    return True


def send_template(conn: dict, chat: dict, name: str, language: str, params: list[str], body: str) -> None:
    """A message Meta approved in advance: the only kind allowed when the person has not written for 24 hours."""
    address = {"to": chat["contact"]} if chat["contact"].isdigit() else {"recipient": chat["contact"]}
    reply = call("POST", f"{conn['external_id']}/messages", conn["secrets"]["access_token"], json={
        "messaging_product": "whatsapp", "recipient_type": "individual", **address, "type": "template",
        "template": {"name": name, "language": {"code": language or "en"},
                     "components": [{"type": "body", "parameters": [{"type": "text", "text": p[:200]} for p in params]}]}})
    wamid = (reply.get("messages") or [{}])[0].get("id")
    _record(chat["id"], wamid, "out", "system", "text", body, status="sent")


def window_open(chat: dict) -> bool:
    return time.time() - chat["last_in_at"] < WINDOW - 300


# ---------------------------------------------------------------- managers
def new_link_code(conn: dict) -> dict:
    code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
    run("UPDATE wa_agents SET link_code = ?, link_expires = ? WHERE conn_id = ?",
        (code, time.time() + LINK_CODE_TTL, conn["id"]))
    digits = re.sub(r"\D", "", conn["secrets"].get("phone", ""))
    return {"code": f"LINK {code}", "link": f"https://wa.me/{digits}?text=LINK%20{code}" if digits else "",
            "minutes": LINK_CODE_TTL // 60}


def _try_link(conn: dict, chat: dict, text: str) -> bool:
    match = LINK_RE.match(text)
    if not match:
        return False
    # clearing the code in the same statement makes it single use
    if not run("UPDATE wa_agents SET link_code = '', link_expires = 0 WHERE conn_id = ? AND link_code = ? AND link_expires > ?",
               (conn["id"], match.group(1).upper(), time.time())):
        send_text(conn, chat, "This code is not valid any more. Create a new one in OmniStudio.", "system")
        return True
    run("INSERT OR REPLACE INTO wa_managers (conn_id, contact, name) VALUES (?, ?, ?)",
        (conn["id"], chat["contact"], chat["name"]))
    send_text(conn, chat, "You are now a manager of this number. Send me a photo or video with a request like "
              "\"post this tomorrow 6 pm\", or ask \"what can you do?\". I always ask before I change anything.", "system")
    return True


def is_manager(chat: dict) -> bool:
    if linked_user(chat):
        return True
    return bool(row("SELECT 1 AS x FROM wa_managers WHERE conn_id = ? AND contact IN (?, ?)",
                    (chat["conn_id"], chat["contact"], chat["wa_user_id"] or chat["contact"])))


def notify_managers(conn: dict, text: str) -> int:
    """Only managers who wrote in the last 24 hours can be reached without a paid template."""
    sent = 0
    for chat in rows("SELECT c.* FROM wa_chats c JOIN wa_managers m ON m.conn_id = c.conn_id AND m.contact = c.contact "
                     "WHERE c.conn_id = ? AND c.last_in_at > ?", (conn["id"], time.time() - WINDOW)):
        try:
            send_text(conn, chat, text, "system")
            sent += 1
        except WhatsAppError as exc:
            logger.info("Manager alert failed: %s", exc)
    return sent


# ---------------------------------------------------------------- sending
def _record(chat_id: str, wamid: str | None, direction: str, author: str, kind: str, body: str,
            media_id: str | None = None, button: str = "", status: str = "", when: float | None = None) -> bool:
    now = when or time.time()
    added = run("INSERT OR IGNORE INTO wa_messages (chat_id, wamid, direction, author, kind, body, media_id, button, status, "
                "created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (chat_id, wamid, direction, author, kind, body, media_id, button, status, now))
    if added:
        run("UPDATE wa_chats SET last_at = MAX(last_at, ?) WHERE id = ?", (now, chat_id))
    return bool(added)


def _send(conn: dict, chat: dict, message: dict, body: str, author: str) -> None:
    if time.time() - chat["last_in_at"] > WINDOW:
        raise WhatsAppError("WhatsApp only allows replies within 24 hours of the person's last message.")
    address = {"to": chat["contact"]} if chat["contact"].isdigit() else {"recipient": chat["contact"]}
    reply = call("POST", f"{conn['external_id']}/messages", conn["secrets"]["access_token"], json={
        "messaging_product": "whatsapp", "recipient_type": "individual", **address, **message})
    wamid = (reply.get("messages") or [{}])[0].get("id")
    _record(chat["id"], wamid, "out", author, "text", body, status="sent")


def send_text(conn: dict, chat: dict, text: str, author: str) -> None:
    text = text.strip()
    for start in range(0, min(len(text), 12000), 4000):  # WhatsApp's limit is 4096 per message
        part = text[start:start + 4000]
        _send(conn, chat, {"type": "text", "text": {"body": part, "preview_url": False}}, part, author)


def send_buttons(conn: dict, chat: dict, text: str, buttons: list[tuple[str, str]], author: str = "system") -> None:
    _send(conn, chat, {"type": "interactive", "interactive": {
        "type": "button", "body": {"text": text[:1024]},
        "action": {"buttons": [{"type": "reply", "reply": {"id": key, "title": title[:20]}} for key, title in buttons]},
    }}, text[:1024], author)


def show_typing(conn: dict, wamid: str) -> None:
    try:
        call("POST", f"{conn['external_id']}/messages", conn["secrets"]["access_token"], json={
            "messaging_product": "whatsapp", "status": "read", "message_id": wamid,
            "typing_indicator": {"type": "text"}})
    except WhatsAppError:
        pass  # cosmetic only


def download(conn: dict, wa_media_id: str, limit: int = MAX_DOWNLOAD) -> tuple[bytes, str]:
    token = conn["secrets"]["access_token"]
    info = call("GET", str(wa_media_id), token)
    host = urlparse(info.get("url", "")).hostname or ""
    if not info["url"].startswith("https://") or not host.endswith((".fbsbx.com", ".facebook.com", ".whatsapp.net")):
        raise WhatsAppError("WhatsApp returned an unexpected file address.")
    data = bytearray()
    try:
        with httpx.Client(timeout=120) as client, client.stream(
                "GET", info["url"], headers={"Authorization": f"Bearer {token}"}) as response:
            response.raise_for_status()
            for chunk in response.iter_bytes(1024 * 1024):
                data += chunk
                if len(data) > limit:
                    raise WhatsAppError("That file is too large.")
    except httpx.HTTPError as exc:
        raise WhatsAppError(f"The file could not be downloaded ({type(exc).__name__}).") from exc
    return bytes(data), info.get("mime_type", "")


# ---------------------------------------------------------------- receiving
def _chat_for(conn: dict, phone: str, user_id: str, name: str) -> dict:
    """People with a WhatsApp username may arrive without a phone number, so either id can find the chat."""
    contact = phone or user_id
    find = ("SELECT * FROM wa_chats WHERE conn_id = ? AND (contact = ? OR (? != '' AND (wa_user_id = ? OR contact = ?))) "
            "ORDER BY contact = ? DESC LIMIT 1", (conn["id"], contact, user_id, user_id, user_id, contact))
    chat = row(*find)
    if not chat:
        run("INSERT OR IGNORE INTO wa_chats (id, conn_id, owner_id, contact, wa_user_id, name) VALUES (?, ?, ?, ?, ?, ?)",
            (f"wac_{uuid.uuid4().hex[:14]}", conn["id"], conn["owner_id"], contact, user_id, name[:100]))
        chat = row(*find)
    elif (name and name[:100] != chat["name"]) or (user_id and user_id != chat["wa_user_id"]):
        run("UPDATE wa_chats SET name = ?, wa_user_id = ? WHERE id = ?",
            (name[:100] or chat["name"], user_id or chat["wa_user_id"], chat["id"]))
        chat = row(*find)
    return chat


def _content(message: dict) -> tuple[str, str, str, str]:
    """(kind, text, media id at WhatsApp, pressed button id)"""
    kind = message.get("type", "unknown")
    part = message.get(kind) if isinstance(message.get(kind), dict) else {}
    if kind == "text":
        return "text", part.get("body", ""), "", ""
    if kind == "interactive":
        pressed = part.get("button_reply") or part.get("list_reply") or {}
        return "text", pressed.get("title", ""), "", pressed.get("id", "")
    if kind == "button":
        return "text", part.get("text", ""), "", part.get("payload", "")
    if kind == "location":
        return kind, f"{part.get('name', '')} {part.get('latitude', '')},{part.get('longitude', '')}".strip(), "", ""
    return kind, part.get("caption", ""), str(part.get("id", "")), ""


def handle(payload: dict) -> None:
    """One webhook delivery from Meta (object: whatsapp_business_account)."""
    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            field, value = change.get("field"), change.get("value") or {}
            if field == "account_update":
                _account_update(str(entry.get("id", "")), value)
                continue
            conn = by_phone_id(str((value.get("metadata") or {}).get("phone_number_id", "")))
            if not conn:
                continue
            if field == "messages":
                for status in value.get("statuses", []):
                    _status(status)
                people = value.get("contacts", [])
                for message in value.get("messages", []):
                    _receive(conn, message, people)
            elif field == "smb_message_echoes":
                for message in value.get("message_echoes", []):
                    _owner_replied(conn, message)


def _account_update(waba_id: str, value: dict) -> None:
    if value.get("event") not in ("PARTNER_REMOVED", "ACCOUNT_DELETED", "PARTNER_APP_UNINSTALLED"):
        return
    waba_id = str((value.get("waba_info") or {}).get("waba_id") or waba_id)
    for item in rows("SELECT id, owner_id FROM connections WHERE platform = 'whatsapp'"):
        conn = connections.get(item["id"], item["owner_id"])
        if conn["secrets"].get("waba_id") == waba_id:
            run("UPDATE connections SET status = 'disconnected' WHERE id = ?", (conn["id"],))


def _status(status: dict) -> None:
    """Delivery ticks can arrive out of order; never move backwards."""
    before = {"delivered": ("sent",), "read": ("sent", "delivered"), "failed": ("sent",)}.get(status.get("status"), ())
    for old in before:
        run("UPDATE wa_messages SET status = ? WHERE wamid = ? AND direction = 'out' AND status = ?",
            (status["status"], status.get("id"), old))


def _receive(conn: dict, message: dict, people: list[dict]) -> None:
    from hub import wa_agent

    sent_at = float(message.get("timestamp") or time.time())
    kind, text, wa_media_id, button = _content(message)
    if time.time() - sent_at > WINDOW or kind in ("reaction", "system", "unsupported", "unknown"):
        return
    phone, user_id = str(message.get("from") or ""), str(message.get("from_user_id") or "")
    person = next((p for p in people if phone and p.get("wa_id") == phone or user_id and p.get("user_id") == user_id), {})
    chat = _chat_for(conn, phone, user_id, (person.get("profile") or {}).get("name", ""))
    if _record(chat["id"], message.get("id"), "in", "customer", kind, text, button=button, when=sent_at):
        run("UPDATE wa_chats SET last_in_at = MAX(last_in_at, ?), unread = unread + 1 WHERE id = ?", (sent_at, chat["id"]))
        chat["last_in_at"] = max(chat["last_in_at"], sent_at)
        if text.strip().lower() in STOP_WORDS:
            run("UPDATE wa_chats SET stopped = 1, answered_id = (SELECT MAX(id) FROM wa_messages WHERE chat_id = ?) "
                "WHERE id = ?", (chat["id"], chat["id"]))
            send_text(conn, chat, "Automatic replies are off. Send START to turn them on again.", "system")
            return
        if text.strip().lower() == "start" and chat["stopped"]:
            run("UPDATE wa_chats SET stopped = 0 WHERE id = ?", (chat["id"],))
        if _try_link(conn, chat, text) or _try_user_link(conn, chat, text):
            run("UPDATE wa_chats SET unread = 0, answered_id = (SELECT MAX(id) FROM wa_messages WHERE chat_id = ?) "
                "WHERE id = ?", (chat["id"], chat["id"]))
            return
        if wa_media_id:
            _fetch_media(conn, chat, message, kind, wa_media_id)
    # also reached when Meta repeats an event, so an interrupted answer is still given once
    wa_agent.respond(conn, chat["id"])


def _fetch_media(conn: dict, chat: dict, message: dict, kind: str, wa_media_id: str) -> None:
    """Managers' photos and videos go to the media library; voice notes become text."""
    from hub import wa_agent

    try:
        if kind == "audio":
            audio, mime = download(conn, wa_media_id, 16 * 1024 * 1024)
            body = wa_agent.voice_to_text(conn, audio, mime)
            run("UPDATE wa_messages SET body = ? WHERE wamid = ?", (body[:4000], message["id"]))
        elif kind in ("image", "video", "document") and is_manager(chat):
            data, mime = download(conn, wa_media_id)
            suffix = EXTENSIONS.get(mime.split(";")[0])
            if not suffix:
                raise WhatsAppError("Send photos as JPG/PNG and videos as MP4.")
            stored = media.store(linked_user(chat) or conn["owner_id"], f"whatsapp-{time.strftime('%Y%m%d-%H%M%S')}{suffix}", [data])
            run("UPDATE wa_messages SET media_id = ? WHERE wamid = ?", (stored["id"], message["id"]))
    except Exception as exc:  # the text part of the message is still answered
        logger.warning("WhatsApp media skipped: %s", exc)
        if is_manager(chat):
            send_text(conn, chat, f"I could not use that file: {str(exc)[:200]}", "system")


def _owner_replied(conn: dict, message: dict) -> None:
    """The owner answered from the WhatsApp Business app: the AI steps back in that chat."""
    kind, text, _, _ = _content(message)
    contact = str(message.get("to") or message.get("to_user_id") or "")
    if not contact or kind in ("revoke", "edit", "reaction"):
        return
    chat = _chat_for(conn, contact if contact.isdigit() else "", "" if contact.isdigit() else contact, "")
    if _record(chat["id"], message.get("id"), "out", "human", kind, text, status="sent",
               when=float(message.get("timestamp") or time.time())):
        take_over(chat["id"])


def take_over(chat_id: str) -> None:
    run("UPDATE wa_chats SET mode = 'human', human_at = ?, needs_human = '', unread = 0 WHERE id = ?",
        (time.time(), chat_id))


def view(conn_id: str, owner_id: str) -> dict:
    """Settings of a number as the web page shows them (no secrets)."""
    agent = row("SELECT * FROM wa_agents WHERE conn_id = ? AND owner_id = ?", (conn_id, owner_id))
    agent["account_ids"] = json.loads(agent["account_ids"])
    agent["own_key"] = bool(agent.pop("secret"))
    for hidden in ("link_code", "link_expires", "owner_id"):
        agent.pop(hidden)
    agent["enabled"] = bool(agent["enabled"])
    agent["platform"] = bool(agent.get("platform"))
    from hub.wa_agent import skills_of  # wa_agent imports this module
    agent["skills"] = skills_of(agent)
    agent["manager_skills"] = skills_of(agent, manager=True)
    agent["managers"] = rows("SELECT contact, name, linked_at FROM wa_managers WHERE conn_id = ? ORDER BY linked_at", (conn_id,))
    return agent
