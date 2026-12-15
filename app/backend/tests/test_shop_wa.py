"""Partner shop WhatsApp linking: a secret page shows WAHA's live QR, then «Подключено»; strangers get 404."""
import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from routers import shop_wa as R
from services import shop_wa as S


@pytest.fixture
def app(monkeypatch):
    monkeypatch.setenv("WAHA_API_KEY", "k")
    monkeypatch.setenv("WAHA_RAKETA_URL", "http://waha-raketa:3000")
    state = {"status": "SCAN_QR_CODE"}

    def handler(request):
        assert request.headers["X-Api-Key"] == "k"
        if request.url.path == "/api/sessions/default":
            return httpx.Response(200, json={"status": state["status"]})
        if request.url.path == "/api/sessions/default/restart":
            state["status"] = "SCAN_QR_CODE"
            return httpx.Response(201, json={})
        if request.url.path == "/api/default/auth/qr":
            return httpx.Response(200, content=b"\x89PNG", headers={"content-type": "image/png"})
        return httpx.Response(404)

    real = httpx.AsyncClient
    monkeypatch.setattr(R.httpx, "AsyncClient", lambda *a, **kw: real(transport=httpx.MockTransport(handler)))
    a = FastAPI()
    a.include_router(R.router)
    return TestClient(a), state


def test_the_secret_page_shows_the_live_qr_until_linked(app):
    client, state = app
    base = f"/api/v1/shop-wa/raketa/link/{S.link_token('raketa')}"
    page = client.get(base)
    assert page.status_code == 200 and "Ракета" in page.text and page.headers["cache-control"] == "no-store"
    assert client.get(base + "/status").json() == {"status": "SCAN_QR_CODE"}
    assert client.get(base + "/qr.png").content == b"\x89PNG"
    state["status"] = "WORKING"
    assert client.get(base + "/status").json() == {"status": "WORKING"}
    assert client.get(base + "/qr.png").status_code == 409          # linked: no QR any more


def test_an_open_page_restarts_a_gateway_that_gave_up(app):
    client, state = app
    state["status"] = "FAILED"
    base = f"/api/v1/shop-wa/raketa/link/{S.link_token('raketa')}"
    assert client.get(base + "/status").json() == {"status": "STARTING"}
    assert client.get(base + "/status").json() == {"status": "SCAN_QR_CODE"}


def test_a_wrong_token_or_shop_sees_nothing(app):
    client, _ = app
    assert client.get("/api/v1/shop-wa/raketa/link/0000").status_code == 404
    assert client.get(f"/api/v1/shop-wa/raketa/link/{S.link_token('raketa')}/qr.png".replace("raketa/link", "other/link")).status_code == 404
    assert client.get(f"/api/v1/shop-wa/other/link/{S.link_token('other')}").status_code == 404


def test_the_webhook_needs_the_key(app):
    client, _ = app
    assert client.post("/api/v1/shop-wa/raketa/waha?key=bad", json={}).status_code == 403
    assert client.post("/api/v1/shop-wa/raketa/waha?key=k", json={}).json() == {"ok": True}
