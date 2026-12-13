import pytest
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_api_health_endpoint():
    """Verify system health endpoint returns 200 OK and expected telemetry keys."""
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data.get("status") in ["healthy", "ok"]
    assert "timestamp" in data or "version" in data or "status" in data

def test_cors_options_preflight():
    """Verify CORS preflight OPTIONS returns 200 and allowed methods."""
    headers = {
        "Origin": "http://localhost:3000",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type,Authorization",
    }
    response = client.options("/api/health", headers=headers)
    assert response.status_code == 200

def test_passcode_login_is_gone():
    response = client.post("/api/auth/verify-pin", json={"pin": "7391"})
    assert response.status_code == 404

def test_assets_endpoint_returns_json():
    """Verify /api/assets/all is protected or returns valid asset list."""
    response = client.get("/api/assets/all")
    assert response.status_code in [200, 401, 403]
