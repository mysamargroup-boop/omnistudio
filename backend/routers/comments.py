"""Instagram comment automation rules."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from hub import comments, connections
from hub.db import audit, row, rows, run
from hub.integrations import is_configured
from routers.social import current_user

router = APIRouter(prefix="/api/comments", tags=["Comment automation"])


class RuleRequest(BaseModel):
    conn_id: str = Field(max_length=40)
    name: str = Field(min_length=1, max_length=80)
    media_id: str = Field(default="", max_length=60, pattern=r"^\d*$")
    keywords: list[str] = Field(default_factory=list, max_length=20)
    public_replies: list[str] = Field(default_factory=list, max_length=10)
    ai_reply: bool = False
    dm_text: str = Field(default="", max_length=1000)
    link: str = Field(default="", max_length=500)
    follow_gate: bool = False
    gate_text: str = Field(default="", max_length=80)


class Toggle(BaseModel):
    enabled: bool


def _own(rule_id: str, user: dict) -> dict:
    rule = row("SELECT * FROM comment_rules WHERE id = ? AND owner_id = ?", (rule_id, user["user_id"]))
    if not rule:
        raise HTTPException(status_code=404, detail="Rule not found")
    return rule


def _friendly(action):
    try:
        return action()
    except comments.CommentError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("")
def overview(user: dict = Depends(current_user)):
    accounts = []
    for item in connections.listing(user["user_id"]):
        if item["platform"] == "instagram":
            ready = bool(connections.get(item["id"], user["user_id"])["secrets"].get("automation"))
            accounts.append({"id": item["id"], "name": item["name"], "status": item["status"], "ready": ready})
    recent = rows("SELECT e.username, e.text, e.status, e.note, e.created_at, r.name AS rule FROM comment_events e "
                  "LEFT JOIN comment_rules r ON r.id = e.rule_id WHERE e.owner_id = ? ORDER BY e.created_at DESC LIMIT 50",
                  (user["user_id"],))
    return {"accounts": accounts, "rules": comments.listing(user["user_id"]), "recent": recent,
            "available": is_configured("instagram")}


@router.get("/posts/{conn_id}")
def posts(conn_id: str, user: dict = Depends(current_user)):
    conn = connections.get(conn_id, user["user_id"])
    if not conn or conn["platform"] != "instagram":
        raise HTTPException(status_code=404, detail="Instagram account not found")
    return {"posts": _friendly(lambda: comments.posts(conn))}


@router.post("/rules")
def create(payload: RuleRequest, user: dict = Depends(current_user)):
    rule_id = _friendly(lambda: comments.save_rule(user["user_id"], payload.model_dump()))
    audit(user["email"], "comment_rule.created", rule_id)
    return {"id": rule_id}


@router.put("/rules/{rule_id}")
def update(rule_id: str, payload: RuleRequest, user: dict = Depends(current_user)):
    _own(rule_id, user)
    return {"id": _friendly(lambda: comments.save_rule(user["user_id"], payload.model_dump(), rule_id))}


@router.patch("/rules/{rule_id}")
def toggle(rule_id: str, payload: Toggle, user: dict = Depends(current_user)):
    comments.set_enabled(_own(rule_id, user)["id"], payload.enabled)
    return {"success": True}


@router.delete("/rules/{rule_id}")
def delete(rule_id: str, user: dict = Depends(current_user)):
    _own(rule_id, user)
    run("DELETE FROM comment_events WHERE rule_id = ?", (rule_id,))
    run("DELETE FROM comment_rules WHERE id = ?", (rule_id,))
    return {"success": True}
