"""Отзывы о местах на карте: only a resident with a confirmed phone rates, once per place, every review waits
for the owner, and only published reviews make the stars."""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from core.auth import create_access_token
from core.database import Base, get_db
from models.admin_auth import AdminCredentials
from models.auth import User
from models.directory_entries import Directory_entries
from models.user_management import UserSession
from models.logistics import LogisticsTask, CourierProfile  # noqa: F401
from models.food_shifts import FoodShift  # noqa: F401
from routers import admin_auth, directory_reviews
from services import directory_reviews as svc

B = '/api/v1/directory-reviews'


@pytest.fixture
async def env(monkeypatch):
    engine = create_async_engine('sqlite+aiosqlite:///:memory:')
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    now = datetime.now(timezone.utc)
    async with maker() as db:
        db.add_all([User(id='ann', name='Анна Ким', phone='+77000000001', role='user', status='active', is_active=True, bonus_balance=0, phone_verified_at=now),
                    User(id='bob', name='Bob', phone='+77000000002', role='user', status='active', is_active=True, bonus_balance=0, phone_verified_at=now),
                    User(id='eve', name='Ева', phone='+77000000003', role='user', status='active', is_active=True, bonus_balance=0, phone_verified_at=None),
                    AdminCredentials(username='owner', password_hash='x', is_active=True),
                    Directory_entries(id=1, entry_name='Аптека Сортировка', category='Аптеки', is_published=True, latitude=49.97, longitude=73.21),
                    Directory_entries(id=2, entry_name='Черновик', category='Магазины', is_published=False)])
        await db.flush()
        for uid in ('ann', 'bob', 'eve'):
            db.add(UserSession(user_id=uid, token_jti=uid + '-s', is_active=True, expires_at=now + timedelta(hours=1)))
        await db.commit()

    async def database():
        async with maker() as db:
            yield db
    notes = []

    async def note(data):
        notes.append(data)
        return True
    monkeypatch.setattr(directory_reviews, 'notify_new_directory_review', note)
    app = FastAPI()
    app.include_router(directory_reviews.router)
    app.dependency_overrides[get_db] = database
    svc._ready.clear()
    h = {u: {'Authorization': 'Bearer ' + create_access_token({'sub': u, 'role': 'user', 'jti': u + '-s'})} for u in ('ann', 'bob', 'eve')}
    h['owner'] = {'Authorization': 'Bearer ' + admin_auth._create_admin_jwt('owner')}
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
        yield client, h, notes
    await engine.dispose()


@pytest.mark.asyncio
async def test_a_review_waits_for_the_owner_and_only_published_ones_make_the_stars(env):
    client, h, notes = env
    r = await client.post(f'{B}/place/1', headers=h['ann'], json={'rating': 5, 'text': '  Вежливые   фармацевты '})
    assert r.status_code == 200 and r.json()['status'] == 'pending' and r.json()['author'] == 'Анна К.'
    assert notes[0]['place'] == 'Аптека Сортировка' and notes[0]['text'] == 'Вежливые фармацевты'
    await client.post(f'{B}/place/1', headers=h['bob'], json={'rating': 2, 'text': 'Долго ждал'})
    assert (await client.get(f'{B}/summary')).json()['items'] == {}              # nothing published yet
    mine = (await client.get(f'{B}/place/1', headers=h['ann'])).json()
    assert mine['count'] == 0 and mine['mine'] == {'rating': 5, 'text': 'Вежливые фармацевты', 'status': 'pending'}

    queue = (await client.get(f'{B}/admin', headers=h['owner'])).json()
    assert queue['pending'] == 2 and {i['author'] for i in queue['items']} == {'Анна К.', 'Bob'}
    ann = next(i for i in queue['items'] if i['author'] == 'Анна К.')
    bob = next(i for i in queue['items'] if i['author'] == 'Bob')
    assert (await client.post(f'{B}/admin/{ann["id"]}/status', headers=h['owner'], json={'status': 'published'})).status_code == 200
    await client.post(f'{B}/admin/{bob["id"]}/status', headers=h['owner'], json={'status': 'hidden'})
    assert (await client.get(f'{B}/summary')).json()['items'] == {'1': {'rating': 5.0, 'count': 1}}
    place = (await client.get(f'{B}/place/1')).json()
    assert place['rating'] == 5.0 and [i['author'] for i in place['items']] == ['Анна К.'] and place['mine'] is None

    # a changed review goes back to the owner, and the old stars leave the place until then
    await client.post(f'{B}/place/1', headers=h['ann'], json={'rating': 1, 'text': 'Стало хуже'})
    assert (await client.get(f'{B}/summary')).json()['items'] == {}


@pytest.mark.asyncio
async def test_who_may_write_and_where(env):
    client, h, _ = env
    assert (await client.post(f'{B}/place/1', json={'rating': 5})).status_code == 401
    r = await client.post(f'{B}/place/1', headers=h['eve'], json={'rating': 5})
    assert r.status_code == 403 and 'телефон' in r.json()['detail']
    assert (await client.post(f'{B}/place/2', headers=h['ann'], json={'rating': 5})).status_code == 404   # a draft is not on the map
    assert (await client.post(f'{B}/place/1', headers=h['ann'], json={'rating': 6})).status_code == 422
    assert (await client.get(f'{B}/admin', headers=h['ann'])).status_code == 403
    assert (await client.post(f'{B}/admin/1/status', headers=h['owner'], json={'status': 'deleted'})).status_code == 400
