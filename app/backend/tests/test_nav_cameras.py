"""Speed cameras for the navigator: the OSM ones are there from the start, the admin adds Sortirovka's, strangers can't."""
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from core.database import Base, get_db
from models.admin_auth import AdminCredentials
from models.logistics import LogisticsTask, CourierProfile  # noqa: F401  (tables other models point at)
from models.food_shifts import FoodShift  # noqa: F401
from routers import admin_auth, nav_cameras
from services import nav_cameras as service

B = '/api/v1/nav-cameras'


@pytest.fixture
async def env():
    engine = create_async_engine('sqlite+aiosqlite:///:memory:')
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as db:
        db.add(AdminCredentials(username='owner', password_hash='x', is_active=True)); await db.commit()

    async def database():
        async with maker() as db:
            yield db
    app = FastAPI(); app.include_router(nav_cameras.router); app.dependency_overrides[get_db] = database
    service._ready.clear()
    owner = {'Authorization': 'Bearer ' + admin_auth._create_admin_jwt('owner')}
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
        yield client, owner
    await engine.dispose()


@pytest.mark.asyncio
async def test_cameras_start_with_osm_and_the_owner_adds_and_removes(env):
    client, owner = env
    start = (await client.get(B)).json()['items']
    assert len(start) == len(service.OSM_SEED) and start[0]['max_speed'] == 60
    r = await client.post(B, headers=owner, json={'latitude': 49.9745, 'longitude': 73.2160, 'max_speed': 40, 'note': ' у школы  №46 '})
    assert r.status_code == 201 and r.json()['note'] == 'у школы №46'
    assert len((await client.get(B)).json()['items']) == len(start) + 1
    assert (await client.delete(f"{B}/{r.json()['id']}", headers=owner)).status_code == 200
    assert (await client.delete(f"{B}/{r.json()['id']}", headers=owner)).status_code == 404
    assert len((await client.get(B)).json()['items']) == len(start)


@pytest.mark.asyncio
async def test_strangers_and_far_points_are_refused(env):
    client, owner = env
    assert (await client.post(B, json={'latitude': 49.97, 'longitude': 73.21})).status_code == 401
    assert (await client.post(B, headers=owner, json={'latitude': 55.75, 'longitude': 37.61})).status_code == 422
    assert (await client.delete(f'{B}/1')).status_code == 401
