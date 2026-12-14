"""Guards for the proxy/CORS/docs hardening and the admin's key check."""
from fastapi.testclient import TestClient
from starlette.requests import Request

from hub import integrations
from limiter import get_real_client_ip
from main import app


def _request(headers: dict) -> Request:
    raw = [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    return Request({"type": "http", "headers": raw, "client": ("10.0.0.9", 1)})


def test_client_ip_ignores_spoofed_headers():
    headers = {"X-Forwarded-For": "1.1.1.1, 203.0.113.5", "CF-Connecting-IP": "2.2.2.2"}
    assert get_real_client_ip(_request(headers)) == "203.0.113.5"
    assert get_real_client_ip(_request({})) == "10.0.0.9"


def test_api_docs_are_off_and_cors_is_narrow():
    client = TestClient(app)
    for path in ("/docs", "/redoc", "/openapi.json", "/api/openapi.json"):
        assert client.get(path).status_code in (401, 404), path
    allowed = lambda origin: client.get("/api/health", headers={"Origin": origin}).headers.get("access-control-allow-origin")
    assert allowed("https://vid.flairloop.com") == "https://vid.flairloop.com"
    assert allowed("https://evil.flairloop.com") is None


def test_key_check_reads_provider_answer(monkeypatch):
    class Reply:
        status_code = 400

        def __init__(self, body):
            self.body = body

        def json(self):
            return self.body

    monkeypatch.setattr(integrations, "is_configured", lambda provider: True)
    monkeypatch.setattr(integrations, "get_config", lambda provider: {"client_id": "a", "client_secret": "b"})
    for body, expected in (({"error": "invalid_grant", "error_description": "Malformed auth code."}, True),
                           ({"error": "invalid_client", "error_description": "The OAuth client was not found."}, False)):
        monkeypatch.setattr(integrations.httpx.Client, "post", lambda self, url, body=body, **kw: Reply(body))
        assert integrations.verify("google")[0] is expected
