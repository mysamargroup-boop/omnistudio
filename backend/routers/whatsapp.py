"""WhatsApp numbers, their AI agent, the shared inbox and leads. Everything is per user."""
import csv
import io
import json
import time

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from hub import ai, connections, wa_agent, wa_skills
from hub import whatsapp as wa
from hub.db import audit, row, rows, run
from routers.social import current_user
from services.encryption_service import encrypt_secret

router = APIRouter(prefix="/api/whatsapp", tags=["WhatsApp"])


def _number(conn_id: str, user: dict) -> dict:
    conn = connections.get(conn_id, user["user_id"])
    if not conn or conn["platform"] != "whatsapp":
        raise HTTPException(status_code=404, detail="WhatsApp number not found")
    return conn


def _chat(chat_id: str, user: dict) -> dict:
    chat = row("SELECT * FROM wa_chats WHERE id = ? AND owner_id = ?", (chat_id, user["user_id"]))
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    return chat


def _friendly(action):
    try:
        return action()
    except (wa.WhatsAppError, ai.AIError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ---------------------------------------------------------------- numbers
class ConnectRequest(BaseModel):
    code: str = Field(min_length=10, max_length=2000)
    waba_id: str = Field(max_length=40)
    phone_number_id: str = Field(default="", max_length=40)
    coexist: bool = False


class ManualRequest(BaseModel):
    token: str = Field(min_length=20, max_length=1000)
    waba_id: str = Field(max_length=40)
    phone_number_id: str = Field(max_length=40)


class PinRequest(BaseModel):
    pin: str = Field(pattern=r"^\d{6}$")


@router.get("/numbers")
def numbers(user: dict = Depends(current_user)):
    found = [c for c in connections.listing(user["user_id"]) if c["platform"] == "whatsapp"]
    waiting = {r["conn_id"]: r for r in rows(
        "SELECT conn_id, SUM(CASE WHEN needs_human != '' THEN 1 ELSE 0 END) AS needs, SUM(CASE WHEN unread > 0 THEN 1 ELSE 0 END) AS unread FROM wa_chats WHERE owner_id = ? GROUP BY conn_id",
        (user["user_id"],))}
    for item in found:
        counts = waiting.get(item["id"], {})
        agent = row("SELECT enabled, platform FROM wa_agents WHERE conn_id = ?", (item["id"],))
        item.update(needs_person=counts.get("needs") or 0, unread=counts.get("unread") or 0, agent_on=bool(agent and agent["enabled"]),
                    shared=bool(agent and agent["platform"]))
    return {"numbers": found, "setup": wa.setup()}


@router.post("/connect")
def connect(payload: ConnectRequest, user: dict = Depends(current_user)):
    result = _friendly(lambda: wa.connect_with_code(user["user_id"], payload.code, payload.waba_id,
                                                    payload.phone_number_id, payload.coexist))
    audit(user["email"], "connection.whatsapp", result["id"])
    return result


@router.post("/connect-manual")
def connect_manual(payload: ManualRequest, user: dict = Depends(current_user)):
    result = _friendly(lambda: wa.connect(user["user_id"], payload.token.strip(), payload.waba_id.strip(),
                                          payload.phone_number_id.strip(), False))
    audit(user["email"], "connection.whatsapp", result["id"])
    return result


@router.post("/numbers/{conn_id}/pin")
def send_pin(conn_id: str, payload: PinRequest, user: dict = Depends(current_user)):
    _friendly(lambda: wa.finish_with_pin(_number(conn_id, user), payload.pin))
    return {"success": True}


@router.delete("/numbers/{conn_id}")
def disconnect(conn_id: str, user: dict = Depends(current_user)):
    wa.remove(_number(conn_id, user))
    audit(user["email"], "connection.removed", conn_id)
    return {"success": True}


# ---------------------------------------------------------------- agent settings
class AgentRequest(BaseModel):
    enabled: bool = False
    business: str = Field(default="", max_length=600)
    knowledge: str = Field(default="", max_length=20000)
    tone: str = Field(default="friendly", max_length=60)
    language: str = Field(default="same language as the customer", max_length=60)
    provider: str = Field(default="", max_length=20)
    model: str = Field(default="", max_length=120, pattern=r"^[A-Za-z0-9._:/-]*$")
    account_ids: list[str] = Field(default_factory=list, max_length=50)
    daily_limit: int = Field(default=300, ge=1, le=5000)
    resume_hours: int = Field(default=12, ge=0, le=168)
    instructions: str | None = Field(default=None, max_length=4000)
    skills: list[dict] | None = Field(default=None, max_length=wa_skills.MAX_SKILLS)
    manager_skills: list[dict] | None = Field(default=None, max_length=wa_skills.MAX_SKILLS)


class KeyRequest(BaseModel):
    provider: str = Field(max_length=20)
    key: str = Field(min_length=10, max_length=300)
    model: str = Field(default="", max_length=120, pattern=r"^[A-Za-z0-9._:/-]*$")


class TryRequest(BaseModel):
    messages: list[dict[str, str]] = Field(min_length=1, max_length=20)


@router.get("/numbers/{conn_id}/agent")
def get_agent(conn_id: str, user: dict = Depends(current_user)):
    _number(conn_id, user)
    saved = ai.saved_keys(user["user_id"])
    return {"agent": wa.view(conn_id, user["user_id"]), "library": wa_skills.library(), "manager_library": wa_skills.library(manager=True),
            "providers": [{"id": p, "label": v[0], "default_model": v[1], "saved": p in saved} for p, v in ai.PROVIDERS.items()],
            "accounts": [c for c in connections.listing(user["user_id"]) if c["kind"] in ("social", "cloud")]}


@router.put("/numbers/{conn_id}/agent")
def put_agent(conn_id: str, payload: AgentRequest, user: dict = Depends(current_user)):
    _number(conn_id, user)
    agent = row("SELECT provider, secret FROM wa_agents WHERE conn_id = ?", (conn_id,))
    provider = agent["provider"] if agent["secret"] else payload.provider  # the number's own key fixes its provider
    if provider and not agent["secret"] and provider not in ai.saved_keys(user["user_id"]):
        raise HTTPException(status_code=400, detail="Save a key for that AI first.")
    mine = {c["id"] for c in connections.listing(user["user_id"]) if c["kind"] in ("social", "cloud")}
    if payload.enabled and not (payload.business.strip() and payload.knowledge.strip()):
        raise HTTPException(status_code=400, detail="Describe the business and add some facts before turning the agent on.")
    if payload.enabled:
        _friendly(lambda: wa_agent.brain({"secret": agent["secret"], "provider": provider, "model": payload.model}, user))
    run("UPDATE wa_agents SET enabled = ?, business = ?, knowledge = ?, tone = ?, language = ?, provider = ?, model = ?, "
        "account_ids = ?, daily_limit = ?, resume_hours = ? WHERE conn_id = ?",
        (int(payload.enabled), payload.business.strip(), payload.knowledge.strip(), payload.tone.strip() or "friendly",
         payload.language.strip() or "same language as the customer", provider, payload.model if provider else "",
         json.dumps([a for a in payload.account_ids if a in mine]), payload.daily_limit, payload.resume_hours, conn_id))
    if payload.instructions is not None:
        run("UPDATE wa_agents SET instructions = ? WHERE conn_id = ?", (payload.instructions.strip(), conn_id))
    if payload.skills is not None:  # an older page that does not send skills leaves them alone
        run("UPDATE wa_agents SET skills = ? WHERE conn_id = ?",
            (json.dumps(wa_skills.clean(payload.skills), ensure_ascii=False), conn_id))
    if payload.manager_skills is not None:
        run("UPDATE wa_agents SET manager_skills = ? WHERE conn_id = ?",
            (json.dumps(wa_skills.clean(payload.manager_skills), ensure_ascii=False), conn_id))
    return {"agent": wa.view(conn_id, user["user_id"])}


@router.put("/numbers/{conn_id}/key")
def put_key(conn_id: str, payload: KeyRequest, user: dict = Depends(current_user)):
    """A key just for this number, so an end client can pay for their own AI."""
    _number(conn_id, user)
    if payload.provider not in ai.PROVIDERS:
        raise HTTPException(status_code=404, detail="Unknown provider")
    model = payload.model or ai.PROVIDERS[payload.provider][1]
    _friendly(lambda: ai.generate(payload.provider, payload.key.strip(), model, "Reply with OK"))
    run("UPDATE wa_agents SET provider = ?, model = ?, secret = ? WHERE conn_id = ?",
        (payload.provider, payload.model, encrypt_secret(payload.key.strip()), conn_id))
    return {"success": True}


class PlatformRequest(BaseModel):
    on: bool


@router.put("/numbers/{conn_id}/platform")
def set_platform(conn_id: str, payload: PlatformRequest, user: dict = Depends(current_user)):
    """Admin only: make this the one OmniStudio number every user chats with about their own videos."""
    if "*" not in user["permissions"]:
        raise HTTPException(status_code=403, detail="Only the admin can choose the OmniStudio number.")
    _number(conn_id, user)
    run("UPDATE wa_agents SET platform = 0")
    if payload.on:
        run("UPDATE wa_agents SET platform = 1, enabled = 0 WHERE conn_id = ?", (conn_id,))  # no customer assistant on it
    audit(user["email"], "whatsapp.platform", conn_id if payload.on else "off")
    return {"agent": wa.view(conn_id, user["user_id"])}


@router.delete("/numbers/{conn_id}/key")
def delete_key(conn_id: str, user: dict = Depends(current_user)):
    _number(conn_id, user)
    run("UPDATE wa_agents SET provider = '', model = '', secret = '' WHERE conn_id = ?", (conn_id,))
    return {"success": True}


@router.post("/numbers/{conn_id}/try")
def try_agent(conn_id: str, payload: TryRequest, user: dict = Depends(current_user)):
    """Test chat on the website. Nothing is sent on WhatsApp."""
    _number(conn_id, user)
    history = [{"who": "THEM" if m.get("who") == "them" else "US", "text": m.get("text", "")[:2000]} for m in payload.messages]
    return _friendly(lambda: wa_agent.customer_answer(
        row("SELECT * FROM wa_agents WHERE conn_id = ?", (conn_id,)), user, history))


@router.post("/numbers/{conn_id}/link-code")
def link_code(conn_id: str, user: dict = Depends(current_user)):
    return wa.new_link_code(_number(conn_id, user))


@router.delete("/numbers/{conn_id}/managers/{contact}")
def remove_manager(conn_id: str, contact: str, user: dict = Depends(current_user)):
    _number(conn_id, user)
    run("DELETE FROM wa_pending WHERE chat_id IN (SELECT id FROM wa_chats WHERE conn_id = ? AND contact = ?)", (conn_id, contact))
    run("DELETE FROM wa_managers WHERE conn_id = ? AND contact = ?", (conn_id, contact))
    return {"success": True}


# ---------------------------------------------------------------- inbox
class SendRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


class ChatUpdate(BaseModel):
    mode: str = Field(pattern="^(ai|human)$")


def _chat_view(chat: dict) -> dict:
    keep = ("id", "contact", "name", "mode", "needs_human", "unread", "lead_name", "lead_need", "lead_contact", "last_at")
    return {**{k: chat[k] for k in keep}, "stopped": bool(chat["stopped"]), "manager": wa.is_manager(chat),
            "can_reply": time.time() - chat["last_in_at"] < wa.WINDOW, "preview": chat.get("preview") or ""}


@router.get("/numbers/{conn_id}/chats")
def chats(conn_id: str, user: dict = Depends(current_user)):
    _number(conn_id, user)
    found = rows("SELECT c.*, (SELECT CASE WHEN body = '' THEN '[' || kind || ']' ELSE substr(body, 1, 80) END FROM wa_messages "
                 "WHERE chat_id = c.id ORDER BY id DESC LIMIT 1) AS preview FROM wa_chats c WHERE conn_id = ? "
                 "ORDER BY needs_human != '' DESC, last_at DESC LIMIT 200", (conn_id,))
    return {"chats": [_chat_view(c) for c in found]}


@router.get("/chats/{chat_id}/messages")
def messages(chat_id: str, user: dict = Depends(current_user)):
    chat = _chat(chat_id, user)
    run("UPDATE wa_chats SET unread = 0 WHERE id = ?", (chat_id,))
    found = rows("SELECT id, direction, author, kind, body, media_id, status, created_at FROM wa_messages WHERE chat_id = ? "
                 "ORDER BY id DESC LIMIT 200", (chat_id,))
    return {"chat": _chat_view(chat), "messages": found[::-1]}


@router.post("/chats/{chat_id}/send")
def send(chat_id: str, payload: SendRequest, user: dict = Depends(current_user)):
    chat = _chat(chat_id, user)
    _friendly(lambda: wa.send_text(_number(chat["conn_id"], user), chat, payload.text, "human"))
    wa.take_over(chat_id)
    return {"success": True}


@router.patch("/chats/{chat_id}")
def update_chat(chat_id: str, payload: ChatUpdate, user: dict = Depends(current_user)):
    _chat(chat_id, user)
    if payload.mode == "human":
        wa.take_over(chat_id)
    else:
        run("UPDATE wa_chats SET mode = 'ai', needs_human = '' WHERE id = ?", (chat_id,))
    return {"success": True}


@router.delete("/chats/{chat_id}")
def delete_chat(chat_id: str, user: dict = Depends(current_user)):
    """For customers who ask for their data to be removed."""
    _chat(chat_id, user)
    for table in ("wa_messages", "wa_pending"):
        run(f"DELETE FROM {table} WHERE chat_id = ?", (chat_id,))
    run("DELETE FROM wa_chats WHERE id = ?", (chat_id,))
    return {"success": True}


# ---------------------------------------------------------------- numbers and leads
@router.get("/numbers/{conn_id}/stats")
def stats(conn_id: str, user: dict = Depends(current_user)):
    _number(conn_id, user)
    since = time.time() - 30 * 86400
    # counted per day (India time) in Python, so the same query works on SQLite and Postgres
    by_day: dict[str, dict] = {}
    for m in rows("SELECT m.created_at, m.direction, m.author FROM wa_messages m JOIN wa_chats c ON c.id = m.chat_id "
                  "WHERE c.conn_id = ? AND m.created_at > ?", (conn_id, since)):
        day = time.strftime("%Y-%m-%d", time.gmtime(m["created_at"] + 330 * 60))
        item = by_day.setdefault(day, {"day": day, "received": 0, "ai": 0, "human": 0})
        item["received"] += m["direction"] == "in"
        item["ai"] += m["author"] == "ai"
        item["human"] += m["author"] == "human"
    daily = [by_day[d] for d in sorted(by_day)]
    totals = row("SELECT COUNT(*) AS chats, SUM(CASE WHEN lead_at > 0 THEN 1 ELSE 0 END) AS leads, SUM(CASE WHEN needs_human != '' THEN 1 ELSE 0 END) AS waiting, SUM(stopped) AS stopped "
                 "FROM wa_chats WHERE conn_id = ? AND last_at > ?", (conn_id, since))
    return {"daily": daily, "totals": {**{k: v or 0 for k, v in totals.items()},
                                       **{k: sum(d[k] or 0 for d in daily) for k in ("received", "ai", "human")}}}


def _cell(value) -> str:
    """Customers type these values; a leading = + - @ would run as a formula in Excel."""
    text = str(value or "")
    return f"'{text}" if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


@router.get("/numbers/{conn_id}/leads.csv")
def leads_csv(conn_id: str, user: dict = Depends(current_user)):
    _number(conn_id, user)
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["Name", "WhatsApp", "Needs", "Other contact", "First seen (UTC)"])
    for c in rows("SELECT * FROM wa_chats WHERE conn_id = ? AND lead_at > 0 ORDER BY lead_at DESC", (conn_id,)):
        writer.writerow([_cell(v) for v in (c["lead_name"] or c["name"], c["contact"], c["lead_need"], c["lead_contact"],
                                            time.strftime("%Y-%m-%d %H:%M", time.gmtime(c["lead_at"])))])
    return Response("\ufeff" + out.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="whatsapp-leads.csv"'})
