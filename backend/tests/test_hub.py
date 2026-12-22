"""Accounts, approval, permissions, per-user isolation and publishing (no real network)."""
import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

import database
from config import settings
from hub import cloud, connections, engine, integrations, publishers
from hub.db import init_hub_db, row, run
from limiter import limiter
from main import app

ADMIN = "admin@example.test"
PASSWORD = "test-password-123"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DB_FILE", tmp_path / "test.db")
    monkeypatch.setattr(settings, "OUTPUTS_PATH", tmp_path)
    monkeypatch.setattr(settings, "JWT_SECRET", "unit-test-secret-unit-test-secret")
    monkeypatch.setattr(settings, "ADMIN_EMAIL", ADMIN)
    monkeypatch.setattr(settings, "ADMIN_SETUP_CODE", "setup-code")
    monkeypatch.setattr(limiter, "enabled", False)
    database.init_database()
    init_hub_db()
    return TestClient(app)


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def make_admin(client):
    res = client.post("/api/auth/register", json={
        "email": ADMIN, "name": "Admin", "password": PASSWORD, "setup_code": "setup-code"})
    assert res.status_code == 200, res.text
    return bearer(res.json()["access_token"])


def make_member(client, admin, email="member@example.test"):
    assert client.post("/api/auth/register", json={"email": email, "name": "M", "password": PASSWORD}).json()["status"] == "pending"
    user_id = next(u["id"] for u in client.get("/api/admin/users", headers=admin).json()["users"] if u["email"] == email)
    approved = client.patch(f"/api/admin/users/{user_id}", headers=admin, json={"status": "active"})
    assert approved.status_code == 200
    token = client.post("/api/auth/login", json={"email": email, "password": PASSWORD,
                                                 "code": approved.json()["activation_code"]}).json()["access_token"]
    return user_id, bearer(token)


def test_admin_email_needs_setup_code(client):
    body = {"email": ADMIN, "name": "Intruder", "password": PASSWORD}
    assert client.post("/api/auth/register", json=body).status_code == 403
    assert client.post("/api/auth/register", json={**body, "setup_code": "guess"}).status_code == 403


def test_pending_user_cannot_sign_in(client):
    make_admin(client)
    client.post("/api/auth/register", json={"email": "p@example.test", "name": "P", "password": PASSWORD})
    res = client.post("/api/auth/login", json={"email": "p@example.test", "password": PASSWORD})
    assert res.status_code == 403 and "approval" in res.json()["detail"]


def test_old_passcode_grants_nothing(client, monkeypatch):
    monkeypatch.setattr(settings, "STUDIO_PASSCODE", "7391")
    assert client.get("/api/settings/keys", headers=bearer("7391")).status_code == 401
    assert client.post("/api/auth/verify-pin", json={"pin": "7391"}).status_code == 404


def test_member_is_limited_to_social(client):
    admin = make_admin(client)
    user_id, member = make_member(client, admin)
    for path in ("/api/settings/keys", "/api/admin/users", "/api/admin/higgsfield", "/api/image/models",
                 "/api/assets/all", "/api/publish/accounts", "/api/apify/anything-unknown"):
        status = client.get(path, headers=member).status_code
        assert status in (403, 404), (path, status)
    assert client.get("/api/settings/keys", headers=member).status_code == 403
    assert client.get("/api/admin/higgsfield", headers=member).status_code == 403
    assert client.get("/api/assets/all", headers=member).status_code == 403
    assert client.get("/api/social/connections", headers=member).status_code == 200
    # the admin can grant a studio feature, and suspension cuts access at once
    client.patch(f"/api/admin/users/{user_id}", headers=admin, json={"permissions": ["studio.vault"]})
    assert client.get("/api/assets/all", headers=member).status_code == 200
    assert client.get("/api/social/connections", headers=member).status_code == 403
    client.patch(f"/api/admin/users/{user_id}", headers=admin, json={"status": "suspended"})
    assert client.get("/api/assets/all", headers=member).status_code == 401


def test_publishing_report_is_opt_in_and_owner_scoped(client):
    admin = make_admin(client)
    user_id, member = make_member(client, admin)
    assert client.get("/api/social/report", headers=member).status_code == 403
    access = {"permissions": ["social.publish", "social.report"]}
    assert client.patch(f"/api/admin/users/{user_id}", headers=admin, json=access).status_code == 200
    draft = {"mode": "draft", "text": "Private draft", "targets": []}
    assert client.post("/api/social/posts", headers=member, json=draft).status_code == 200
    assert client.get("/api/social/report", headers=member).json() == {"counts": {"draft": 1}}
    assert client.get("/api/social/report", headers=admin).json() == {"counts": {}}
    client.patch(f"/api/admin/users/{user_id}", headers=admin, json={"reset_permissions": True})
    assert client.get("/api/social/report", headers=member).status_code == 403


def test_higgsfield_cannot_be_granted(client):
    admin = make_admin(client)
    user_id, _ = make_member(client, admin)
    res = client.patch(f"/api/admin/users/{user_id}", headers=admin, json={"permissions": ["higgsfield.use"]})
    assert res.status_code == 400


def test_data_is_isolated_between_users(client):
    admin = make_admin(client)
    first_id, first = make_member(client, admin, "a@example.test")
    _, second = make_member(client, admin, "b@example.test")
    media = client.post("/api/social/media", headers=first, files={"file": ("x.jpg", b"123", "image/jpeg")}).json()
    conn_id = connections.save(first_id, "facebook", "pg1", "Page A", {"access_token": "secret-token"})
    listing = client.get("/api/social/connections", headers=first).text
    assert "Page A" in listing and "secret-token" not in listing
    assert client.get(f"/api/social/media/{media['id']}/file", headers=first).status_code == 200
    assert client.get(f"/api/social/media/{media['id']}/file", headers=second).status_code == 404
    assert client.delete(f"/api/social/connections/{conn_id}", headers=second).status_code == 404
    res = client.post("/api/social/posts", headers=second, json={"text": "hi", "targets": [conn_id]})
    assert res.status_code == 400


def test_publish_is_real_once_and_retry_skips_successes(client, monkeypatch):
    admin = make_admin(client)
    user_id, member = make_member(client, admin)
    good = connections.save(user_id, "facebook", "pg1", "Good", {"access_token": "t"})
    bad = connections.save(user_id, "linkedin", "li1", "Bad", {"access_token": "t"})
    calls = []

    def fake(conn, *args):
        calls.append(conn["name"])
        if conn["name"] == "Bad":
            raise publishers.PublishError("token rejected")
        return "post-1"

    monkeypatch.setattr(publishers, "publish", fake)
    post = client.post("/api/social/posts", headers=member, json={"text": "hello", "targets": [good, bad]}).json()["post"]
    saved = client.get("/api/social/posts", headers=member).json()["posts"][0]
    assert saved["status"] == "partial" and "token rejected" in saved["error"]
    engine.publish_post(post["id"])
    assert calls == ["Good", "Bad", "Bad"], "a successful target must never be posted twice"


def test_scheduled_post_waits_and_claim_is_exclusive(client, monkeypatch):
    admin = make_admin(client)
    user_id, member = make_member(client, admin)
    conn = connections.save(user_id, "facebook", "pg1", "Page", {"access_token": "t"})
    calls = []
    monkeypatch.setattr(publishers, "publish", lambda *a: calls.append(1) or "id")
    later = client.post("/api/social/posts", headers=member, json={
        "text": "later", "targets": [conn], "scheduled_at": "2099-01-01T10:00:00+05:30"}).json()["post"]
    assert engine.tick() == 0 and not calls
    run("UPDATE publish_posts SET status = 'publishing' WHERE id = ?", (later["id"],))
    engine.publish_post(later["id"])
    assert not calls, "a post another worker claimed must be left alone"


def test_automation_posts_each_file_once(client, monkeypatch):
    admin = make_admin(client)
    user_id, member = make_member(client, admin)
    source = connections.save(user_id, "s3", "bucket", "Bucket", {"access_key": "a", "secret_key": "b", "bucket": "bucket"})
    target = connections.save(user_id, "facebook", "pg1", "Page", {"access_token": "t"})
    monkeypatch.setattr(cloud, "list_folder", lambda conn, folder: [{"id": "clip.mp4", "name": "my_clip.mp4", "folder": False}])
    from hub import media
    monkeypatch.setattr(cloud, "download", lambda conn, file_id, owner: media.store(owner, "my_clip.mp4", [b"video"]))
    texts = []
    monkeypatch.setattr(publishers, "publish", lambda conn, title, text, *a: texts.append(text) or "id")
    rule = client.post("/api/social/automations", headers=member, json={
        "name": "r", "source_id": source, "targets": [target], "caption": "New: {filename}", "every_hours": 24}).json()
    assert engine.tick() == 1
    run("UPDATE automations SET next_run_at = 0 WHERE id = ?", (rule["id"],))
    engine.tick()
    assert texts == ["New: my clip"]
    assert row("SELECT last_result FROM automations")["last_result"] == "No new files in the folder."


def test_oauth_start_and_callback(client, monkeypatch):
    admin = make_admin(client)
    user_id, member = make_member(client, admin)
    assert client.post("/api/social/connect/facebook", headers=member).status_code == 400  # not set up yet
    client.put("/api/admin/integrations/meta", headers=admin, json={"client_id": "app", "client_secret": "shh"})
    assert "shh" not in client.get("/api/admin/integrations", headers=admin).text
    assert "shh" not in row("SELECT config FROM integration_apps")["config"]
    url = client.post("/api/social/connect/facebook", headers=member).json()["url"]
    state = httpx.URL(url).params["state"]

    def fake_get(self, url, **kwargs):
        if url.endswith("/me/accounts"):
            data = {"data": [{"id": "1", "name": "My Page", "access_token": "page-token"}]}
        else:
            data = {"access_token": "user-token", "expires_in": 3600}
        return httpx.Response(200, json=data)

    monkeypatch.setattr(httpx.Client, "get", fake_get)
    # a different browser (no cookie) must not be able to finish the flow
    other = TestClient(app).get(f"/api/oauth/callback/meta?state={state}&code=c")
    assert "Connect again" in other.text
    done = client.get(f"/api/oauth/callback/meta?state={state}&code=c")
    assert "Connected 1 account" in done.text
    assert client.get("/api/social/connections", headers=member).json()["connections"][0]["name"] == "My Page"
    assert "expired" in client.get(f"/api/oauth/callback/meta?state={state}&code=c",
                                   cookies={f"oauth_{state[:16]}": state}).text


def test_s3_endpoint_cannot_reach_internal_hosts(client):
    admin = make_admin(client)
    _, member = make_member(client, admin)
    for endpoint in ("http://example.com", "https://127.0.0.1:9000", "https://10.0.0.5", "https://localhost"):
        res = client.post("/api/social/connect-s3", headers=member, json={
            "access_key": "abc", "secret_key": "abc", "bucket": "abc", "endpoint": endpoint})
        assert res.status_code == 400, endpoint


def test_email_approval_link_needs_a_click(client):
    make_admin(client)
    client.post("/api/auth/register", json={"email": "p@example.test", "name": "<b>P</b>", "password": PASSWORD})
    user = row("SELECT id FROM users WHERE email = 'p@example.test'")
    from datetime import timedelta
    from hub.users import sign
    token = sign({"sub": user["id"], "auth_type": "approve"}, timedelta(days=1))
    page = client.get(f"/api/auth/approve?token={token}")
    assert "<b>P</b>" not in page.text
    assert row("SELECT status FROM users WHERE id = ?", (user["id"],))["status"] == "pending"
    client.post("/api/auth/approve", data={"token": token, "decision": "approve"})
    assert row("SELECT status FROM users WHERE id = ?", (user["id"],))["status"] == "active"


def test_unreadable_saved_secret_is_ignored():
    from database import _readable

    assert _readable({"OPENAI_API_KEY": "gAAAAAlost-key", "name": "x"}) == {"name": "x"}

def test_instagram_login(client, monkeypatch):
    admin = make_admin(client)
    _, member = make_member(client, admin)
    client.put("/api/admin/integrations/instagram", headers=admin, json={"client_id":"ig-app", "client_secret":"test"})
    url = httpx.URL(client.post("/api/social/connect/instagram", headers=member).json()["url"])
    assert url.host == "www.instagram.com" and url.params["enable_fb_login"] == "0"
    assert url.params["redirect_uri"].endswith("/callback/instagram")

    def fake_get(self, url, **kwargs):
        assert url.startswith("https://graph.instagram.com/")
        data = {"username":"example", "user_id":"42"} if url.endswith("/me") else {"access_token":"long"}
        return httpx.Response(200, json=data)

    monkeypatch.setattr(httpx.Client, "get", fake_get)
    monkeypatch.setattr(httpx.Client, "post", lambda *a, **kw: httpx.Response(200, json={"access_token":"short"}))
    done = client.get("/api/oauth/callback/instagram?state=" + url.params["state"] + "&code=c")
    assert "Connected 1 account" in done.text
    assert client.get("/api/social/connections", headers=member).json()["connections"][0]["name"] == "@example"

def test_channel_dashboard(client, monkeypatch):
    admin = make_admin(client)
    owner, member = make_member(client, admin)
    conn = connections.save(owner, "instagram", "42", "@sample",
                            {"access_token":"test", "instagram_login":True})
    url = "/api/social/connections/" + conn + "/metrics"
    assert client.get(url, headers=admin).status_code == 404
    def fake_get(self, url, **kwargs):
        assert url.startswith("https://graph.instagram.com/")
        return httpx.Response(200, request=httpx.Request("GET",url), json={"followers_count":105,"media_count":3})
    monkeypatch.setattr(httpx.Client,"get",fake_get)
    assert client.get(url, headers=member).json() == {"metrics":{"Followers":105,"Posts":3}}
