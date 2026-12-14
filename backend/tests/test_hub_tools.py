import io
import shutil
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from config import settings
from hub import editor, insights
from hub.db import run
from hub.users import create_session_token, create_user, get_user
from limiter import limiter
from main import app

client = TestClient(app)


def _user(role="member", status="active"):
    user = create_user(f"t{uuid.uuid4().hex[:8]}@example.test", "Tester", "a-long-test-password", role, status)
    return user, {"Authorization": f"Bearer {create_session_token(user)}"}


def test_member_needs_activation_code_after_approval(monkeypatch):
    monkeypatch.setattr(limiter, "enabled", False)  # other tests use up the per-minute login quota
    admin_headers = {"Authorization": f"Bearer {settings.BACKEND_API_TOKEN}"}
    user, _ = _user(status="pending")
    approved = client.patch(f"/api/admin/users/{user['id']}", json={"status": "active"}, headers=admin_headers).json()
    code = approved["activation_code"]  # no SMTP in tests, so it is handed to the admin
    login = {"email": user["email"], "password": "a-long-test-password"}
    assert client.post("/api/auth/login", json=login).status_code == 428
    assert client.post("/api/auth/login", json={**login, "code": "WRONG-000"}).status_code == 401
    assert client.post("/api/auth/login", json={**login, "code": code}).status_code == 200
    assert client.post("/api/auth/login", json=login).status_code == 200


def test_first_admin_is_protected():
    primary = create_user(settings.ADMIN_EMAIL, "Owner", "a-long-test-password", "admin", "active") \
        if not get_user_by_admin_email() else get_user_by_admin_email()
    _, second = _user(role="admin")
    response = client.patch(f"/api/admin/users/{primary['id']}", json={"role": "member"}, headers=second)
    assert response.status_code == 400


def get_user_by_admin_email():
    from hub.users import get_user_by_email
    return get_user_by_email(settings.ADMIN_EMAIL)


def test_member_cannot_reach_server_tools():
    _, headers = _user()
    for path in ("/api/admin/server", "/api/admin/keys", "/api/admin/backups", "/api/video/models"):
        assert client.get(path, headers=headers).status_code == 403, path
    assert client.get("/api/ai/keys", headers=headers).status_code == 200
    assert client.get("/api/insights/accounts", headers=headers).status_code == 200


def test_queue_draft_and_bulk():
    user, headers = _user()
    run("INSERT INTO connections (id, owner_id, platform, kind, external_id, name, secrets) VALUES (?, ?, 'youtube', "
        "'social', 'x', 'Chan', '{}')", (f"con_{user['id']}", user["id"]))
    target = [f"con_{user['id']}"]
    draft = client.post("/api/social/posts", json={"mode": "draft", "text": "idea"}, headers=headers)
    assert draft.json()["post"]["status"] == "draft"
    assert client.post("/api/social/posts", json={"mode": "queue", "text": "a", "targets": target},
                       headers=headers).status_code == 400  # no posting times yet
    slots = [{"weekday": d, "time": "10:00"} for d in range(7)]
    assert client.put("/api/social/queue", json={"slots": slots}, headers=headers).status_code == 200
    first = client.post("/api/social/posts", json={"mode": "queue", "text": "a", "targets": target}, headers=headers)
    second = client.post("/api/social/posts", json={"mode": "queue", "text": "b", "targets": target}, headers=headers)
    assert first.json()["post"]["scheduled_at"] != second.json()["post"]["scheduled_at"]
    edited = client.put(f"/api/social/posts/{draft.json()['post']['id']}", headers=headers,
                        json={"mode": "queue", "text": "idea v2", "targets": target,
                              "options": {"youtube": {"title": "T", "made_for_kids": False}}})
    assert edited.json()["post"]["options"]["youtube"]["title"] == "T"
    client.put("/api/social/queue", json={"slots": []}, headers=headers)
    run("DELETE FROM publish_posts WHERE owner_id = ?", (user["id"],))


def test_instagram_analysis_maths():
    posts = [{"type": "REEL", "caption": "hi #go?", "likes": 30, "comments": 10, "timestamp": "2026-12-01T10:00:00+0000"},
             {"type": "IMAGE", "caption": "yo #go", "likes": 8, "comments": 2, "timestamp": "2026-12-08T10:00:00+0000"}]
    report = insights.analyse({"followers": 1000}, posts, {})
    assert report["summary"]["engagement_rate"] == 2.5
    assert report["by_type"][0]["label"] == "REEL"
    assert report["hashtags"][0] == {"label": "#go", "posts": 2, "avg": 25.0}


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg missing")
def test_editor_renders_vertical_video_with_text(tmp_path):
    from PIL import Image
    first, second = tmp_path / "a.png", tmp_path / "b.png"
    Image.new("RGB", (640, 360), "red").save(first)
    Image.new("RGB", (360, 640), "blue").save(second)
    out = tmp_path / "out.mp4"
    editor.render([first, second], None, {"aspect": "9:16", "fit": "blur", "speed": 1.5, "text": "नमस्ते दुनिया", "fade": True},
                  out, tmp_path)
    info = editor.probe(out)
    assert (info["width"], info["height"]) == (1080, 1920)
    assert info["audio"] and 3.5 < info["duration"] < 4.5
