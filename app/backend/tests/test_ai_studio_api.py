"""HTTP contract tests: public quotes, protected history, no external spending."""
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from routers.ai_studio import router


@pytest.fixture
async def studio_client():
    test_app = FastAPI()
    test_app.include_router(router)
    async with AsyncClient(transport=ASGITransport(app=test_app), base_url="http://test") as client:
        yield client


@pytest.mark.asyncio
async def test_preview_catalog_and_quote(studio_client):
    response = await studio_client.get("/api/v1/ai-studio/catalog")
    assert response.status_code == 200
    assert response.json()["generation_enabled"] is False
    response = await studio_client.post("/api/v1/ai-studio/quote", json={
        "service_id": "photoshoot", "style_id": "luxury",
        "reference_present": True, "reference_consent": True,
        "price_kzt": 1,  # User-supplied prices are ignored.
    })
    assert response.status_code == 200
    assert response.json() == {"price_kzt": 490, "currency": "KZT", "mode": "preview",
                               "payment_available": False, "generation_available": False}


@pytest.mark.asyncio
async def test_reference_validation(studio_client):
    response = await studio_client.post("/api/v1/ai-studio/quote", json={
        "service_id": "animate", "style_id": "natural"
    })
    assert response.status_code == 422
    assert response.json()["detail"] == "reference_required"


@pytest.mark.asyncio
async def test_drafts_and_admin_require_auth(studio_client):
    for path in ("/drafts", "/admin/status"):
        response = await studio_client.get("/api/v1/ai-studio" + path)
        assert response.status_code == 401
    response = await studio_client.delete("/api/v1/ai-studio/drafts/other-user")
    assert response.status_code == 401
