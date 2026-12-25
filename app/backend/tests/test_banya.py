"""Баня: free hours with cleaning gaps, a booking held until the prepayment, bonuses up to 15%, the owner's books."""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from core.auth import create_access_token
from core.database import Base, get_db
from models.admin_auth import AdminCredentials
from models.auth import User
from models.user_management import UserSession
import models.user_notifications  # noqa: F401
from models.logistics import LogisticsTask, CourierProfile  # noqa: F401
from models.food_shifts import FoodShift  # noqa: F401
from routers import admin_auth, banya
from services import banya as svc
from services import banya_telegram as bot

BASE = '/api/v1/banya'
USERS = ('alice', 'bob')


@pytest.fixture
async def env(monkeypatch):
    engine = create_async_engine('sqlite+aiosqlite:///:memory:')
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as db:
        db.add_all([User(id=u, name=u.title(), phone=f'+7700000000{i}', role='user', status='active', is_active=True)
                    for i, u in enumerate(USERS)] + [AdminCredentials(username='stage-admin', password_hash='x', is_active=True)])
        await db.flush()
        for uid in USERS:
            db.add(UserSession(user_id=uid, token_jti=uid + '-s', is_active=True, expires_at=datetime.now(timezone.utc) + timedelta(hours=1)))
        await db.commit()

    async def database():
        async with maker() as db:
            yield db
    app = FastAPI()
    app.include_router(banya.router)
    app.dependency_overrides[get_db] = database
    svc._ready.clear()
    wallet = {'alice': 1000, 'bob': 0}
    spent = {}

    async def balance(db, user):
        return wallet.get(str(user.id), 0)

    async def spend(db, user, booking_id, points):
        wallet[str(user.id)] -= points
        spent[booking_id] = (str(user.id), points)

    async def restore(db, user_id, booking_id):
        uid, points = spent.pop(booking_id)
        wallet[uid] += points
    monkeypatch.setattr(svc, 'bonus_balance', balance)
    monkeypatch.setattr(svc, 'spend_bonus', spend)
    monkeypatch.setattr(svc, 'restore_bonus', restore)
    h = {u: {'Authorization': 'Bearer ' + create_access_token({'sub': u, 'role': 'user', 'jti': u + '-s'})} for u in USERS}
    h['panel'] = {'Authorization': 'Bearer ' + admin_auth._create_admin_jwt('stage-admin')}
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
        r = await client.put(f'{BASE}/admin/settings', json={'enabled': True, 'open': '10:00', 'close': '02:00'}, headers=h['panel'])
        assert r.status_code == 200
        yield client, h, maker, wallet
    await engine.dispose()


def tomorrow():
    return (svc.now().date() + timedelta(days=1)).isoformat()


def slot(grid, time):
    return next(s for s in grid['slots'] if s['time'] == time)


@pytest.mark.asyncio
async def test_price_extra_people_and_bonus_cap(env):
    client, h, maker, wallet = env
    q = (await client.get(f'{BASE}/quote', params={'people': 6, 'minutes': 120, 'bonus': 5000}, headers=h['alice'])).json()
    assert q['total'] == (4000 + 2 * 500) * 2            # 4 included, +500 per extra person per hour
    assert q['bonus_cap'] == 1500 and q['bonus'] == 1000  # 15% cap, but alice has only 1000
    assert q['to_pay'] == 9000 and q['prepay'] == 4500    # 50% prepayment


@pytest.mark.asyncio
async def test_booking_blocks_time_plus_cleaning_and_runs_past_midnight(env):
    client, h, maker, wallet = env
    day = tomorrow()
    made = (await client.post(f'{BASE}/bookings', json={'day': day, 'start': 19 * 60, 'minutes': 120, 'people': 4, 'bonus': 600},
                              headers=h['alice'])).json()
    assert made['status'] == 'pending' and made['bonus'] == 600 and made['to_pay'] == 7400 and made['code'].startswith('BN-')
    assert wallet['alice'] == 400
    grid = (await client.get(f'{BASE}/day/{day}', headers=h['bob'])).json()
    assert not slot(grid, '19:00')['free'] and not slot(grid, '21:00')['free']   # 19–21 + 30 min cleaning
    assert slot(grid, '21:30')['free'] and slot(grid, '18:00')['max_minutes'] == 60
    assert slot(grid, '01:00')['free'] and slot(grid, '01:00')['max_minutes'] == 60   # closes at 02:00
    clash = await client.post(f'{BASE}/bookings', json={'day': day, 'start': 20 * 60, 'minutes': 60, 'people': 2}, headers=h['bob'])
    assert clash.status_code == 400
    late = await client.post(f'{BASE}/bookings', json={'day': day, 'start': 23 * 60 + 30, 'minutes': 120, 'people': 2}, headers=h['bob'])
    assert late.status_code == 200 and late.json()['end'] == '01:30'


@pytest.mark.asyncio
async def test_owner_confirms_prepay_and_closes_the_session_in_the_books(env):
    client, h, maker, wallet = env
    made = (await client.post(f'{BASE}/bookings', json={'day': tomorrow(), 'start': 12 * 60, 'minutes': 90, 'people': 5},
                              headers=h['bob'])).json()
    assert made['total'] == 6750 and made['prepay'] == 3400
    async with maker() as db:
        reply, row = await svc.owner_decide(db, 'ok', made['id'])
        assert 'подтверждена' in reply and row.status == 'confirmed'
        assert 'Уже' in (await svc.owner_decide(db, 'ok', made['id']))[0]
        reply, row = await svc.owner_decide(db, 'rk', made['id'])
        assert row.status == 'done' and row.paid_rest == 'kaspi'
        await bot.answer(db, ['расход', '5000', 'дрова'])
        await bot.answer(db, ['продажа', '1000', 'веник'])
        day = svc.now().date().isoformat()
        rep = await svc.money_report(db, day, day)
    assert rep['income'] == 3400 + 3350 + 1000 and rep['expense'] == 5000 and rep['profit'] == 2750
    assert rep['kaspi'] == 6750 and rep['cash'] == 1000 and rep['expenses'] == {'Дрова': 5000}


@pytest.mark.asyncio
async def test_unpaid_hold_lapses_and_gives_bonuses_back(env):
    client, h, maker, wallet = env
    made = (await client.post(f'{BASE}/bookings', json={'day': tomorrow(), 'start': 15 * 60, 'minutes': 60, 'people': 2, 'bonus': 600},
                              headers=h['alice'])).json()
    assert wallet['alice'] == 400
    async with maker() as db:
        old = (svc.now() - timedelta(minutes=31)).isoformat(timespec='seconds')
        await db.execute(text('UPDATE banya_bookings SET created_at = :o WHERE id = :i'), {'o': old, 'i': made['id']})
        await db.commit()
        assert await svc.expire_holds(db) == [made['id']]
    assert wallet['alice'] == 1000
    grid = (await client.get(f'{BASE}/day/{tomorrow()}', headers=h['bob'])).json()
    assert slot(grid, '15:00')['free']
    mine = (await client.get(BASE, headers=h['alice'])).json()['mine']['bookings']
    assert mine[0]['status'] == 'expired'


@pytest.mark.asyncio
async def test_client_cancels_and_phone_bookings_and_closed_hours(env):
    client, h, maker, wallet = env
    made = (await client.post(f'{BASE}/bookings', json={'day': tomorrow(), 'start': 11 * 60, 'minutes': 60, 'people': 2, 'bonus': 300},
                              headers=h['alice'])).json()
    gone = await client.post(f'{BASE}/bookings/{made["id"]}/cancel', headers=h['alice'])
    assert gone.json()['status'] == 'cancelled' and wallet['alice'] == 1000
    assert (await client.post(f'{BASE}/bookings/{made["id"]}/cancel', headers=h['bob'])).status_code == 400
    d = svc.now().date() + timedelta(days=1)
    async with maker() as db:
        said = await bot.answer(db, ['запись', f'{d.day:02d}.{d.month:02d}', '18:00', '2', '6', '87001112233', 'Ержан'])
        assert 'Записал' in said
        assert 'уже есть бронь' in await bot.answer(db, ['запись', f'{d.day:02d}.{d.month:02d}', '19:00', '1', '2'])
        assert 'Закрыл' in await bot.answer(db, ['закрыть', f'{d.day:02d}.{d.month:02d}', '10:00-11:30', 'ремонт'])
        assert 'Ержан' in await bot.answer(db, [f'{d.day:02d}.{d.month:02d}'])
    grid = (await client.get(f'{BASE}/day/{tomorrow()}', headers=h['bob'])).json()
    assert not slot(grid, '10:00')['free'] and slot(grid, '11:30')['free']
    assert not slot(grid, '20:00')['free'] and slot(grid, '20:30')['free']


@pytest.mark.asyncio
async def test_hidden_until_opened_and_owner_phone_sees_it(env):
    client, h, maker, wallet = env
    async with maker() as db:
        await svc.save_settings(db, {'enabled': False, 'testers': ['+7 700 000 00 01']})
    assert (await client.get(BASE, headers=h['alice'])).status_code == 404
    bob = (await client.get(BASE, headers=h['bob'])).json()
    assert bob['owner_test'] is True and bob['owner_day'] == []
    assert (await client.post(f'{BASE}/bookings', json={'day': tomorrow(), 'start': 600, 'minutes': 45, 'people': 2},
                              headers=h['bob'])).status_code == 400   # 30-minute steps from 1 hour
