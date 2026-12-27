"""Город агентов: заказы видит только владелец, личных данных клиента в ответе нет."""
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from core.auth import create_access_token
from core.database import Base, get_db
from models.admin_auth import AdminCredentials
from models.auth import User
from models.food_orders import Food_orders
from models.food_shifts import FoodShift  # noqa: F401
from models.logistics import CourierProfile, LogisticsTask  # noqa: F401
import models.user_notifications  # noqa: F401
from models.user_management import UserSession
from routers import admin_auth, gorod
from services.gorod import house_only

BASE = "/api/v1/gorod"


def order(oid, status, *, ago=timedelta(0), **extra):
    data = dict(id=oid, restaurant_name="DAM ALEM", status=status, delivery_method="delivery", total_amount=4500,
                customer_name="Секретное Имя", customer_phone="+77001112233", delivery_address="ул. Дружбы, 121, кв. 5, подъезд 2",
                comment="секретный комментарий", order_items=json.dumps([{"name": "Плов", "quantity": 1}] * 2),
                pricing_snapshot=json.dumps({"dropoff_point": {"lat": 49.97, "lng": 73.21}}),
                created_at=(datetime.now(timezone.utc) - ago).isoformat())
    return Food_orders(**{**data, **extra})


@pytest.fixture
async def env():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as db:
        db.add_all([
            User(id="alice", name="Alice", phone="+77000000000", role="user", status="active", is_active=True),
            AdminCredentials(username="stage-admin", password_hash="x", is_active=True),
            order(1, "new"), order(2, "in_progress", pricing_snapshot=None), order(3, "done", delivery_method="pickup"),
            order(4, "done", ago=timedelta(days=3)), order(5, "new", ago=timedelta(days=5)),
            order(6, "new", restaurant_name="Чужое кафе"),
        ])
        await db.flush()
        db.add(UserSession(user_id="alice", token_jti="a", is_active=True, expires_at=datetime.now(timezone.utc) + timedelta(hours=1)))
        await db.commit()

    async def database():
        async with maker() as db:
            yield db
    app = FastAPI()
    app.include_router(gorod.router)
    app.dependency_overrides[get_db] = database
    headers = {"owner": {"Authorization": "Bearer " + admin_auth._create_admin_jwt("stage-admin")},
               "user": {"Authorization": "Bearer " + create_access_token({"sub": "alice", "role": "user", "jti": "a"})}}
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client, headers
    await engine.dispose()


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/orders", "/scene"])
async def test_closed_for_guests_and_residents(env, path):
    client, headers = env
    assert (await client.get(BASE + path)).status_code == 404
    assert (await client.get(BASE + path, headers=headers["user"])).status_code == 404
    assert (await client.get(BASE + path, headers=headers["owner"])).status_code == 200


@pytest.mark.asyncio
async def test_orders_of_dam_alem_without_personal_data(env):
    client, headers = env
    response = await client.get(BASE + "/orders", headers=headers["owner"])
    rows = {row["id"]: row for row in response.json()["orders"]}
    assert set(rows) == {1, 2, 3}  # старые и чужие заказы не показываем
    assert rows[1] == {"id": 1, "status": "new", "method": "delivery", "total": 4500, "count": 2,
                       "address": "ул. Дружбы, 121", "lat": 49.97, "lng": 73.21}
    assert rows[2]["lat"] is None and rows[2]["address"] == "ул. Дружбы, 121"
    assert rows[3]["method"] == "pickup" and rows[3]["address"] == "" and rows[3]["lat"] is None
    for secret in ("Секретное", "7700111", "комментарий", "кв"):
        assert secret not in response.text


@pytest.mark.asyncio
async def test_scene_is_the_district_map(env):
    client, headers = env
    scene = (await client.get(BASE + "/scene", headers=headers["owner"])).json()
    assert len(scene["buildings"]) > 10_000 and scene["roads"] and scene["rails"]


@pytest.mark.parametrize("raw, clean", [
    ("Дружбы 121 кв 5", "Дружбы 121"), ("ул. Победы, 137, квартира 12, код 45", "ул. Победы, 137"),
    ("Квартальная, 7", "Квартальная, 7"), (None, ""),
])
def test_house_only(raw, clean):
    assert house_only(raw) == clean
