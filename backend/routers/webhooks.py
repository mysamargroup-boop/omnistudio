"""Public address Meta calls for WhatsApp messages and Instagram comments. Trust comes from the signature."""
import hmac

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import PlainTextResponse

from hub import webhooks
from hub.integrations import webhook_verify_token

router = APIRouter(prefix="/api/webhooks", tags=["Webhooks"])

MAX_BODY = 3 * 1024 * 1024


@router.get("/meta", response_class=PlainTextResponse)
def confirm(mode: str = Query("", alias="hub.mode"), token: str = Query("", alias="hub.verify_token"),
            challenge: str = Query("", alias="hub.challenge", max_length=200)):
    if mode != "subscribe" or not hmac.compare_digest(token.encode(), webhook_verify_token().encode()):
        raise HTTPException(status_code=403, detail="Wrong verify token")
    return challenge


@router.post("/meta")
async def receive(request: Request, background: BackgroundTasks):
    body = b""
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BODY:
            raise HTTPException(status_code=413, detail="Too large")
    if not await run_in_threadpool(webhooks.signed_by_us, body, request.headers.get("x-hub-signature-256", "")):
        raise HTTPException(status_code=403, detail="Bad signature")
    event_id = await run_in_threadpool(webhooks.keep, body)
    if event_id:
        background.add_task(webhooks.process, event_id)
    return {"ok": True}
