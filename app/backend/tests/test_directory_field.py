"""«Обход района»: the admin adds a sign from the phone with GPS and a photo; it is on the map at once, checked
today by the portal itself; a nearby check warns about a double; strangers can't add."""
import base64
from io import BytesIO

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from PIL import Image
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from core.database import Base, get_db
from models.admin_auth import AdminCredentials
from models.directory_entries import Directory_entries
from models.logistics import LogisticsTask, CourierProfile  # noqa: F401
from models.food_shifts import FoodShift  # noqa: F401
from routers import admin_auth, directory_field
from services import directory_photos

B = '/api/v1/directory-field'


def jpeg() -> str:
    buf = BytesIO(); Image.effect_noise((120, 80), 60).convert('RGB').save(buf, 'JPEG')
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()


@pytest.fixture
async def env():
    engine = create_async_engine('sqlite+aiosqlite:///:memory:')
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as db:
        db.add_all([AdminCredentials(username='owner', password_hash='x', is_active=True),
                    Directory_entries(id=7, entry_name='Аптека у дома', category='Аптеки', latitude=49.97740, longitude=73.21370, is_published=True)])
        await db.commit()

    async def database():
        async with maker() as db:
            yield db
    app = FastAPI(); app.include_router(directory_field.router); app.dependency_overrides[get_db] = database
    directory_photos._ready.clear()
    owner = {'Authorization': 'Bearer ' + admin_auth._create_admin_jwt('owner')}
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
        yield client, owner, maker
    await engine.dispose()


@pytest.mark.asyncio
async def test_a_sign_from_the_street_is_on_the_map_with_its_photo(env):
    client, owner, maker = env
    near = (await client.get(f'{B}/nearby', params={'lat': 49.9775, 'lon': 73.2138}, headers=owner)).json()['items']
    assert [n['entry_name'] for n in near] == ['Аптека у дома']                       # ~15 m away: a possible double
    assert (await client.get(f'{B}/nearby', params={'lat': 49.9800, 'lon': 73.2200}, headers=owner)).json()['items'] == []
    r = await client.post(f'{B}/places', headers=owner, json={'entry_name': '  Магазин  «Берёзка» ', 'category': 'Продукты',
                                                              'latitude': 49.9801, 'longitude': 73.2201, 'phone': '+7 701 111 22 33',
                                                              'opening_hours': 'Ежедневно 8–23', 'photo': jpeg()})
    assert r.status_code == 201, r.text
    place = r.json()
    assert place['entry_name'] == 'Магазин «Берёзка»' and place['is_published'] is True
    assert place['photo_url'].startswith('https://www.sortirovka24.kz/api/v1/directory-photos/')
    async with maker() as db:
        row = await db.get(Directory_entries, place['id'])
        assert row.source_url == 'https://www.sortirovka24.kz/map' and row.verified_at and row.suggested_by == 'field'
    key = place['photo_url'].rsplit('/', 1)[1]
    photo = await client.get(f'/api/v1/directory-photos/{key}')
    assert photo.status_code == 200 and photo.headers['content-type'] == 'image/jpeg'
    assert (await client.get(f'/api/v1/directory-photos/place/{place["id"]}')).json()['items'] == [place['photo_url']]


@pytest.mark.asyncio
async def test_bad_input_and_strangers_are_refused(env):
    client, owner, _ = env
    base = {'entry_name': 'Кафе', 'category': 'Кафе и рестораны', 'latitude': 49.98, 'longitude': 73.22}
    assert (await client.post(f'{B}/places', json=base)).status_code == 401
    assert (await client.post(f'{B}/places', headers=owner, json={**base, 'latitude': 55.75, 'longitude': 37.61})).status_code == 422   # Moscow GPS
    r = await client.post(f'{B}/places', headers=owner, json={**base, 'photo': 'data:image/gif;base64,R0lGOD'})
    assert r.status_code == 400
    async with env[2]() as db:
        from sqlalchemy import func, select
        assert (await db.execute(select(func.count()).select_from(Directory_entries))).scalar_one() == 1      # nothing half-saved
    assert (await client.post(f'{B}/places', headers=owner, json={**base, 'publish': False})).json()['is_published'] is False
    assert (await client.get('/api/v1/directory-photos/zzz.jpg')).status_code == 404
