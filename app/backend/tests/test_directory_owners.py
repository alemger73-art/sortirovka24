"""Кабинет владельца: a resident claims his place, the portal owner approves, then he keeps the card himself
and answers reviews; nobody else can."""
import base64
from datetime import datetime, timedelta, timezone
from io import BytesIO

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from PIL import Image
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from core.auth import create_access_token
from core.database import Base, get_db
from models.admin_auth import AdminCredentials
from models.auth import User
from models.directory_entries import Directory_entries
from models.food_shifts import FoodShift  # noqa: F401
from models.logistics import CourierProfile, LogisticsTask  # noqa: F401
from models.user_management import UserSession
from routers import admin_auth, directory_owners, directory_reviews
from services import directory_extras, directory_owners as svc, directory_photos, directory_reviews as reviews_svc

B = '/api/v1/directory-owners'


@pytest.fixture
async def env(monkeypatch):
    engine = create_async_engine('sqlite+aiosqlite:///:memory:')
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    now = datetime.now(timezone.utc)
    async with maker() as db:
        db.add_all([User(id='boss', name='Ерлан Сапаров', phone='+77000000005', role='user', status='active', is_active=True, bonus_balance=0, phone_verified_at=now),
                    User(id='ann', name='Анна Ким', phone='+77000000001', role='user', status='active', is_active=True, bonus_balance=0, phone_verified_at=now),
                    AdminCredentials(username='owner', password_hash='x', is_active=True),
                    Directory_entries(id=1, entry_name='СТО «Мотор»', category='Авто', is_published=True, latitude=49.97, longitude=73.21, phone='+7 701 000 00 00', source_url='https://www.sortirovka24.kz/map', verified_at='2026-11-30')])
        await db.flush()
        for uid in ('boss', 'ann'):
            db.add(UserSession(user_id=uid, token_jti=uid + '-s', is_active=True, expires_at=now + timedelta(hours=1)))
        await db.commit()

    async def database():
        async with maker() as db:
            yield db
    notes = []

    async def note(data):
        notes.append(data)
    for name in ('notify_new_directory_owner', 'notify_directory_owner_change'):
        monkeypatch.setattr(directory_owners, name, note)
    monkeypatch.setattr(directory_reviews, 'notify_new_directory_review', note)
    app = FastAPI()
    app.include_router(directory_owners.router); app.include_router(directory_reviews.router)
    app.dependency_overrides[get_db] = database
    for module in (svc, directory_extras, directory_photos, reviews_svc):
        module._ready.clear()
    h = {u: {'Authorization': 'Bearer ' + create_access_token({'sub': u, 'role': 'user', 'jti': u + '-s'})} for u in ('boss', 'ann')}
    h['owner'] = {'Authorization': 'Bearer ' + admin_auth._create_admin_jwt('owner')}
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
        yield client, h, notes, maker
    await engine.dispose()


@pytest.mark.asyncio
async def test_claim_approve_then_the_owner_keeps_the_card(env):
    client, h, notes, maker = env
    card = {'phone': '+7 702 222 33 44', 'opening_hours': 'Пн–Сб 9:00–19:00', 'features': ['card'], 'promo_title': 'Замена масла −20%'}
    assert (await client.put(f'{B}/place/1', headers=h['boss'], json=card)).status_code == 403       # not confirmed yet
    assert (await client.post(f'{B}/claim/1', headers=h['boss'], json={'note': 'Я директор'})).json() == {'status': 'pending'}
    assert notes[-1]['place'] == 'СТО «Мотор»' and notes[-1]['phone'] == '+77000000005'
    assert (await client.post(f'{B}/claim/1', headers=h['boss'], json={})).json() == {'status': 'pending'}   # a repeat, no new note
    assert len(notes) == 1
    assert (await client.get(f'{B}/mine', headers=h['boss'])).json() == {'items': {'1': 'pending'}}
    queue = (await client.get(f'{B}/admin', headers=h['owner'])).json()
    assert queue['pending'] == 1 and queue['items'][0]['note'] == 'Я директор'
    await client.post(f'{B}/admin/{queue["items"][0]["id"]}/status', headers=h['owner'], json={'status': 'approved'})

    r = await client.put(f'{B}/place/1', headers=h['boss'], json=card)
    assert r.status_code == 200, r.text
    assert r.json()['phone'] == '+7 702 222 33 44' and r.json()['promo']['title'] == 'Замена масла −20%'
    assert notes[-1] == {'place': 'СТО «Мотор»', 'name': 'Ерлан Сапаров'}
    async with maker() as db:
        assert (await db.get(Directory_entries, 1)).opening_hours == 'Пн–Сб 9:00–19:00'
    buf = BytesIO(); Image.effect_noise((100, 80), 50).convert('RGB').save(buf, 'JPEG')
    photo = 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()
    assert (await client.post(f'{B}/place/1/photo', headers=h['boss'], json={'photo': photo})).status_code == 201
    assert (await client.post(f'{B}/place/1/photo', headers=h['ann'], json={'photo': photo})).status_code == 403


@pytest.mark.asyncio
async def test_only_the_owner_answers_reviews_and_the_answer_shows_under_it(env):
    client, h, _, _ = env
    await client.post('/api/v1/directory-reviews/place/1', headers=h['ann'], json={'rating': 3, 'text': 'Долго ждала'})
    review = (await client.get('/api/v1/directory-reviews/admin', headers=h['owner'])).json()['items'][0]
    await client.post(f'/api/v1/directory-reviews/admin/{review["id"]}/status', headers=h['owner'], json={'status': 'published'})
    assert (await client.post(f'{B}/reply/{review["id"]}', headers=h['ann'], json={'text': 'Сама себе'})).status_code == 403
    await client.post(f'{B}/claim/1', headers=h['boss'], json={})
    claim_id = (await client.get(f'{B}/admin', headers=h['owner'])).json()['items'][0]['id']
    await client.post(f'{B}/admin/{claim_id}/status', headers=h['owner'], json={'status': 'approved'})
    r = await client.post(f'{B}/reply/{review["id"]}', headers=h['boss'], json={'text': '  Простите, добавили мастера '})
    assert r.json() == {'review_id': review['id'], 'reply': 'Простите, добавили мастера'}
    place = (await client.get('/api/v1/directory-reviews/place/1')).json()
    assert place['items'][0]['reply'] == 'Простите, добавили мастера'
    await client.post(f'{B}/reply/{review["id"]}', headers=h['boss'], json={'text': ''})
    assert (await client.get('/api/v1/directory-reviews/place/1')).json()['items'][0]['reply'] is None
