"""«Карта желаний»: closed until opened, private to its owner, «сбылось» marks survive an edit."""
import base64
import contextlib
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from core.auth import create_access_token
from core.database import Base, get_db
from models.auth import User
from models.food_shifts import FoodShift  # noqa: F401
from models.logistics import CourierProfile, LogisticsTask  # noqa: F401
from models.user_management import UserSession
from routers import wishes
from services import wishes as svc

BASE = '/api/v1/wishes'


@pytest.fixture
async def env():
    engine = create_async_engine('sqlite+aiosqlite:///:memory:')
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as db:
        for i, uid in enumerate(('alice', 'bob')):
            db.add(User(id=uid, name=uid, phone=f'+7700000000{i}', role='user', status='active', is_active=True))
            db.add(UserSession(user_id=uid, token_jti=uid + '-s', is_active=True, expires_at=datetime.now(timezone.utc) + timedelta(hours=1)))
        await db.commit()

    async def database():
        async with maker() as db:
            yield db
    app = FastAPI()
    app.include_router(wishes.router)
    app.dependency_overrides[get_db] = database
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://t') as client:
        h = {u: {'Authorization': 'Bearer ' + create_access_token({'sub': u, 'role': 'user', 'jti': u + '-s'})} for u in ('alice', 'bob')}
        yield client, h, contextlib.asynccontextmanager(database)
    await engine.dispose()


HOME = {'icon': 'house', 'text': '  Свой   дом '}
SEA = {'icon': 'sea', 'text': 'Увидеть море'}


@pytest.mark.asyncio
async def test_closed_until_opened_but_the_owner_may_look(env):
    client, h, database = env
    assert (await client.get(BASE, headers=h['alice'])).json() == {'open': False, 'map': None}
    assert (await client.put(BASE, json={'wishes': [HOME]}, headers=h['alice'])).status_code == 403
    async with database() as db:
        key = (await svc.get_settings(db))['preview']
    assert (await client.get(f'{BASE}?preview={key}')).json() == {'open': True, 'map': None}
    assert (await client.put(f'{BASE}?preview={key}', json={'wishes': [HOME]}, headers=h['alice'])).status_code == 200
    assert (await client.get(f'{BASE}?preview=%D1%8F')).json()['open'] is False
    async with database() as db:
        assert (await svc.set_open(db, True))['preview'] == key
    assert (await client.get(BASE, headers=h['alice'])).json()['map']['wishes'][0]['text'] == 'Свой дом'


@pytest.mark.asyncio
async def test_map_is_private_and_marks_survive_an_edit(env):
    client, h, database = env
    async with database() as db:
        await svc.set_open(db, True)
    assert (await client.put(BASE, json={'wishes': [HOME]})).status_code == 401
    for bad in ([], [{'icon': 'house', 'text': ' '}]):
        assert (await client.put(BASE, json={'wishes': bad}, headers=h['alice'])).status_code == 400
    saved = (await client.put(BASE, json={'name': 'Алия', 'theme': 'tree:4821', 'wishes': [HOME, SEA]}, headers=h['alice'])).json()
    home, sea = saved['wishes']
    assert (saved['name'], saved['theme'], home['id'] != sea['id'], sea['done_at']) == ('Алия', 'tree:4821', True, None)
    assert (await client.get(BASE, headers=h['bob'])).json()['map'] is None
    assert (await client.post(f"{BASE}/{sea['id']}", json={'done': True}, headers=h['bob'])).status_code == 400
    assert (await client.post(f"{BASE}/{sea['id']}", json={'done': True}, headers=h['alice'])).json()['wishes'][1]['done_at']
    edited = (await client.put(BASE, json={'theme': 'sky:0', 'wishes': [{**sea, 'icon': '../x', 'text': 'Чёрное море'}, sea, *[HOME] * 12]}, headers=h['alice'])).json()
    assert (edited['theme'], len(edited['wishes'])) == ('sky:1', svc.MAX_WISHES)
    assert edited['wishes'][0]['icon'] == 'star' and edited['wishes'][0]['id'] == sea['id'] and edited['wishes'][0]['done_at'] and not edited['wishes'][1]['done_at']
    assert not (await client.post(f"{BASE}/{sea['id']}", json={'done': False}, headers=h['alice'])).json()['wishes'][0]['done_at']
    await client.delete(BASE, headers=h['alice'])
    assert (await client.get(BASE, headers=h['alice'])).json()['map'] is None


@pytest.mark.asyncio
async def test_own_photo_is_kept_without_sending_it_again(env):
    client, h, database = env
    async with database() as db:
        await svc.set_open(db, True)
    photo = 'data:image/jpeg;base64,' + base64.b64encode(b'\xff\xd8\xff' + b'x' * 300).decode()

    async def put(*items):
        return await client.put(BASE, json={'wishes': list(items)}, headers=h['alice'])
    home = (await put({**HOME, 'photo': photo})).json()['wishes'][0]
    assert home['photo'] == photo
    assert (await put({**home, 'photo': svc.KEEP_PHOTO})).json()['wishes'][0]['photo'] == photo
    assert (await put({**SEA, 'photo': svc.KEEP_PHOTO})).json()['wishes'][0]['photo'] is None      # nothing of its own to keep
    for bad in ('data:image/svg+xml;base64,PHN2Zz4=', 'https://evil.kz/x.jpg', 'data:image/jpeg;base64,PHN2Zz4=', photo + 'A' * svc.MAX_PHOTO, 7):
        assert (await put({**HOME, 'photo': bad})).status_code == 400
    assert (await put(HOME)).json()['wishes'][0]['photo'] is None
