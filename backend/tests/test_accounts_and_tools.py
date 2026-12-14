"""Forgot password, admin-created accounts, readable activity, Higgsfield routes."""
import pytest

import higgsfield_service
from hub import higgsfield, integrations
from routers import auth as auth_routes
from routers import admin as admin_routes
from tests.test_hub import PASSWORD, bearer, client, make_admin, make_member  # noqa: F401


@pytest.fixture
def mails(monkeypatch):
    sent = []

    def capture(to, subject, body):
        sent.append((to, subject, body))
        return True, "sent"

    monkeypatch.setattr(auth_routes, "send_mail", capture)
    monkeypatch.setattr(admin_routes, "send_mail", capture)
    monkeypatch.setattr(auth_routes, "is_configured", lambda provider: True)
    return sent


def test_signup_mails_both_admin_and_applicant(client, mails):
    make_admin(client)
    client.post("/api/auth/register", json={"email": "new@example.test", "name": "New", "password": PASSWORD})
    assert [to for to, _, _ in mails] == ["admin@example.test", "new@example.test"]


def test_reset_link_works_once_and_hides_unknown_accounts(client, mails):
    admin = make_admin(client)
    client.post("/api/admin/users", headers=admin,
                json={"email": "member@example.test", "name": "M", "password": PASSWORD})
    member = bearer(client.post("/api/auth/login",
                                json={"email": "member@example.test", "password": PASSWORD}).json()["access_token"])
    mails.clear()
    known = client.post("/api/auth/forgot", json={"email": "member@example.test"}).json()
    unknown = client.post("/api/auth/forgot", json={"email": "nobody@example.test"}).json()
    assert known == unknown and len(mails) == 1
    token = mails[0][2].split("/reset#")[1].split()[0]
    # a reset token is not a session token
    assert client.get("/api/accounts/me", headers=bearer(token)).status_code == 401
    assert client.post("/api/auth/reset", json={"token": token, "password": "brand-new-pass-1"}).status_code == 200
    assert client.post("/api/auth/reset", json={"token": token, "password": "another-pass-12"}).status_code == 400
    assert client.get("/api/accounts/me", headers=member).status_code == 401  # old sessions end
    login = client.post("/api/auth/login", json={"email": "member@example.test", "password": "brand-new-pass-1"})
    assert login.status_code == 200


def test_admin_creates_a_second_admin(client, mails):
    admin = make_admin(client)
    body = {"email": "boss2@example.test", "name": "Second", "password": PASSWORD, "role": "admin"}
    assert client.post("/api/admin/users", headers=admin, json=body).status_code == 200
    assert client.post("/api/admin/users", headers=admin, json=body).status_code == 409
    token = client.post("/api/auth/login", json={"email": body["email"], "password": PASSWORD}).json()["access_token"]
    assert client.get("/api/admin/users", headers=bearer(token)).status_code == 200
    assert client.post("/api/admin/users", headers=bearer(token),
                       json={**body, "email": "x@example.test", "role": "owner"}).status_code == 400
    events = client.get("/api/admin/audit", headers=admin).json()["events"]
    created = next(e for e in events if e["action"] == "user.created.admin")
    assert created["target_email"] == body["email"]


def test_higgsfield_controls_are_admin_only(client, monkeypatch):
    admin = make_admin(client)
    _, member = make_member(client, admin)
    monkeypatch.setattr(higgsfield, "_call", lambda method, path, body=None: {"url": "https://example.test/authorize"})
    assert client.post("/api/admin/higgsfield/login", headers=member).status_code == 403
    assert client.post("/api/admin/higgsfield/logout", headers=member).status_code == 403
    assert client.post("/api/admin/higgsfield/login", headers=admin).json()["url"].startswith("https://")


def test_higgsfield_callback_accepts_only_the_local_sign_in_address():
    for bad in ("http://example.test:8765/callback?code=1", "http://localhost:80/callback?code=1",
                "http://localhost:8765/other?code=1", "http://localhost:8765/callback", "file:///etc/passwd"):
        assert "Paste the whole address" in higgsfield_service.login_finish(bad)["error"], bad
    assert "expired" in higgsfield_service.login_finish("http://localhost:8765/callback?code=1")["error"]


def test_higgsfield_selects_a_workspace_after_sign_in(monkeypatch):
    chosen = []

    def cli(*args, timeout=40):
        if args[:2] == ("auth", "token"):
            return True, "token"
        if args[:2] == ("account", "status"):
            return (True, "plan: pro") if chosen else (False, "Error: No workspace selected.")
        if args[:2] == ("workspace", "list"):
            return True, '[{"id": "ws_1"}]'
        chosen.append(args[2])
        return True, ""

    monkeypatch.setattr(higgsfield_service, "_cli", cli)
    monkeypatch.setattr(higgsfield_service.shutil, "which", lambda name: "higgsfield")
    assert higgsfield_service.status()["connected"] and chosen == ["ws_1"]


def test_openai_sizes_match_the_model():
    from services.openai_service import openai_size

    assert openai_size("gpt-image-1-mini", "1792x1024") == "1536x1024"
    assert openai_size("gpt-image-2", "1024x1792") == "1024x1536"
    assert openai_size("dall-e-3", "1792x1024") == "1792x1024"
    assert openai_size("dall-e-2", "1792x1024") == "1024x1024"


def test_setup_guide_is_admin_only_and_lists_console_addresses(client):
    admin = make_admin(client)
    _, member = make_member(client, admin)
    assert client.get("/api/admin/setup", headers=member).status_code == 403
    data = client.get("/api/admin/setup", headers=admin).json()
    assert data["urls"]["Privacy policy"].endswith("/privacy")
    google = next(a for a in data["apps"] if a["provider"] == "google")
    assert google["redirect_uri"].endswith("/api/oauth/callback/google") and "client_secret" not in str(data)
