"""«Новогодняя Сортировка»: apply with photos → owner publishes → a vote per nomination per day → winners and voters' draw."""
import base64
import contextlib
import io
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from core.auth import create_access_token
from core.database import Base, get_db
from models.admin_auth import AdminCredentials
from models.auth import User
from models.user_management import UserSession
from models.logistics import LogisticsTask, CourierProfile  # noqa: F401
from models.food_shifts import FoodShift  # noqa: F401
from routers import admin_auth, contest
from services import contest as svc

BASE = '/api/v1/contest'
USERS = ('alice', 'bob', 'carol')


def _day(offset: int) -> str:
    return (datetime.now(svc.KZ).date() + timedelta(days=offset)).isoformat()


APPLY_NOW = {'apply_from': _day(-1), 'apply_to': _day(1), 'vote_from': _day(2), 'vote_to': _day(5)}
VOTE_NOW = {'apply_from': _day(-6), 'apply_to': _day(-3), 'vote_from': _day(-1), 'vote_to': _day(2)}


def _photo() -> str:
    from PIL import Image
    buf = io.BytesIO()
    Image.effect_noise((120, 90), 60).convert('RGB').save(buf, 'JPEG', quality=90)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()


@pytest.fixture
async def env():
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
    app.include_router(contest.router)
    app.dependency_overrides[get_db] = database
    svc._ready.clear()
    h = {u: {'Authorization': 'Bearer ' + create_access_token({'sub': u, 'role': 'user', 'jti': u + '-s'})} for u in USERS}
    h['panel'] = {'Authorization': 'Bearer ' + admin_auth._create_admin_jwt('stage-admin')}
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
        yield client, h
    await engine.dispose()


async def _settings(client, h, dates):
    r = await client.put(f'{BASE}/admin/settings', json={'settings': dates}, headers=h['panel'])
    assert r.status_code == 200, r.text


async def _apply(client, h, user, nomination='yard', title='Двор на Уранова'):
    key = (await client.post(f'{BASE}/photos', json={'image': _photo()}, headers=h[user])).json()['key']
    r = await client.post(f'{BASE}/entries', json={'nomination': nomination, 'title': title, 'street': 'ул. Уранова',
                                                   'about': 'Вся ёлка своими руками', 'photos': [key]}, headers=h[user])
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.asyncio
async def test_full_contest_flow(env):
    client, h = env
    await _settings(client, h, APPLY_NOW)
    entry = await _apply(client, h, 'alice')
    assert entry['status'] == 'pending'

    page = (await client.get(BASE)).json()
    assert page['phase'] == 'apply' and page['entries'] == []  # not shown before the owner checks it

    admin = (await client.get(f'{BASE}/admin', headers=h['panel'])).json()
    assert admin['entries'][0]['user_phone'] == '+77000000000'
    assert (await client.post(f'{BASE}/admin/entries/{entry["id"]}', json={'status': 'published'}, headers=h['panel'])).status_code == 200

    page = (await client.get(BASE)).json()
    assert len(page['entries']) == 1 and page['entries'][0]['votes'] is None
    assert 'user_id' not in page['entries'][0] and 'user_phone' not in page['entries'][0]

    await _settings(client, h, VOTE_NOW)
    assert (await client.post(f'{BASE}/vote', json={'entry_id': entry['id']}, headers=h['alice'])).status_code == 400  # own entry
    assert (await client.post(f'{BASE}/vote', json={'entry_id': entry['id']}, headers=h['bob'])).status_code == 200
    again = await client.post(f'{BASE}/vote', json={'entry_id': entry['id']}, headers=h['bob'])
    assert again.status_code == 400 and 'завтра' in again.json()['detail']
    assert (await client.post(f'{BASE}/vote', json={'entry_id': entry['id']})).status_code == 401

    page = (await client.get(BASE, headers=h['bob'])).json()
    assert page['phase'] == 'vote' and page['entries'][0]['votes'] == 1 and page['mine']['votes'] == {'yard': entry['id']}
    assert page['mine']['tickets'] == 1 and page['draw'] == []

    await client.post(f'{BASE}/admin/entries/{entry["id"]}', json={'place': 1}, headers=h['panel'])
    assert (await client.get(BASE)).json()['entries'][0]['place'] == 1


@pytest.mark.asyncio
async def test_closed_phases_and_bad_input(env):
    client, h = env
    await _settings(client, h, VOTE_NOW)
    key = (await client.post(f'{BASE}/photos', json={'image': _photo()}, headers=h['alice'])).json()['key']
    r = await client.post(f'{BASE}/entries', json={'nomination': 'yard', 'title': 'Двор', 'street': 'Уранова', 'photos': [key]},
                          headers=h['alice'])
    assert r.status_code == 400 and 'закрыт' in r.json()['detail']

    await _settings(client, h, APPLY_NOW)
    stolen = await client.post(f'{BASE}/entries', json={'nomination': 'house', 'title': 'Дом', 'street': 'Уранова', 'photos': [key]},
                               headers=h['bob'])
    assert stolen.status_code == 400  # someone else's photo key does not count
    assert (await client.post(f'{BASE}/photos', json={'image': 'data:text/html;base64,PGI+'}, headers=h['bob'])).status_code == 400
    bad_order = await client.put(f'{BASE}/admin/settings', json={'settings': {'vote_from': _day(-30)}}, headers=h['panel'])
    assert bad_order.status_code == 400


@pytest.mark.asyncio
async def test_admin_needs_owner(env):
    client, h = env
    assert (await client.get(f'{BASE}/admin', headers=h['alice'])).status_code == 403
    assert (await client.put(f'{BASE}/admin/settings', json={'settings': {}})).status_code == 403


@pytest.mark.asyncio
async def test_daily_votes_tickets_and_draw(env, monkeypatch):
    client, h = env
    await _settings(client, h, APPLY_NOW)
    yard = await _apply(client, h, 'alice')
    pet = await _apply(client, h, 'alice', nomination='pet', title='Кот Барсик в колпаке')
    for e in (yard, pet):
        await client.post(f'{BASE}/admin/entries/{e["id"]}', json={'status': 'published'}, headers=h['panel'])
    await _settings(client, h, VOTE_NOW)

    for day in (_day(0), _day(1)):  # bob comes back the next day: a new vote and a second ticket
        monkeypatch.setattr(svc, 'today', lambda d=day: d)
        assert (await client.post(f'{BASE}/vote', json={'entry_id': yard['id']}, headers=h['bob'])).status_code == 200
    assert (await client.post(f'{BASE}/vote', json={'entry_id': pet['id']}, headers=h['bob'])).status_code == 200
    assert (await client.post(f'{BASE}/vote', json={'entry_id': pet['id']}, headers=h['carol'])).status_code == 200
    page = (await client.get(BASE, headers=h['bob'])).json()
    assert page['mine']['tickets'] == 2 and page['mine']['votes'] == {'yard': yard['id'], 'pet': pet['id']}
    assert {e['id']: e['votes'] for e in page['entries']} == {yard['id']: 2, pet['id']: 2}
    assert [e['place'] for e in page['entries']] == [1, 1]  # equal votes share the place

    early = await client.post(f'{BASE}/admin/draw', headers=h['panel'])
    assert early.status_code == 400  # only after voting
    monkeypatch.setattr(svc, 'today', lambda: _day(10))
    await _settings(client, h, {'draw_count': 5})
    drawn = await client.post(f'{BASE}/admin/draw', headers=h['panel'])
    assert drawn.status_code == 200, drawn.text
    assert sorted(w['phone'] for w in drawn.json()['draw']) == ['+77000000001', '+77000000002']  # nobody wins twice
    assert (await client.post(f'{BASE}/admin/draw', headers=h['panel'])).status_code == 400  # held once
    public = (await client.get(BASE)).json()
    assert sorted(public['draw']) == ['Bob, …01', 'Carol, …02'] and 'phone' not in str(public['draw'])
    assert (await client.post(f'{BASE}/admin/draw', headers=h['alice'])).status_code == 403


@pytest.mark.asyncio
async def test_todays_vote_can_be_moved_but_not_added(env, monkeypatch):
    client, h = env
    await _settings(client, h, APPLY_NOW)
    first, second = await _apply(client, h, 'alice'), await _apply(client, h, 'carol', title='Двор на Дружбы')
    for e in (first, second):
        await client.post(f'{BASE}/admin/entries/{e["id"]}', json={'status': 'published'}, headers=h['panel'])
    await _settings(client, h, VOTE_NOW)

    async def votes(entry, day=0):
        monkeypatch.setattr(svc, 'today', lambda: _day(day))
        assert (await client.post(f'{BASE}/vote', json={'entry_id': entry['id']}, headers=h['bob'])).status_code == 200
        page = (await client.get(BASE, headers=h['bob'])).json()
        assert page['mine']['votes'] == {'yard': entry['id']}
        return {e['id']: e['votes'] for e in page['entries']}, page['mine']['tickets']

    assert await votes(first) == ({first['id']: 1, second['id']: 0}, 1)
    assert await votes(second) == ({first['id']: 0, second['id']: 1}, 1)      # moved, not a second vote
    assert await votes(first, day=1) == ({first['id']: 1, second['id']: 1}, 2)  # yesterday's vote stays where it was


def test_places_follow_votes_until_the_owner_marks_winners():
    entries = [{'votes': v, 'place': None} for v in (9, 5, 5, 2, 0)]
    svc.set_places(entries)
    assert [e['place'] for e in entries] == [1, 2, 2, 4, None]
    marked = [{'votes': 9, 'place': 2}, {'votes': 5, 'place': 1}, {'votes': 4, 'place': None}]
    svc.set_places(marked)
    assert [e['place'] for e in marked] == [2, 1, None]


def test_phase_order():
    s = svc.clean_settings({'apply_from': '2026-12-01', 'apply_to': '2026-12-20', 'vote_from': '2026-12-21', 'vote_to': '2026-12-27'})
    assert [svc.phase(s, d) for d in ('2026-11-30', '2026-12-05', '2026-12-21', '2026-12-28')] == ['soon', 'apply', 'vote', 'results']
    assert svc.phase({**s, 'enabled': False}, '2026-12-05') == 'off'
    early = svc.clean_settings({**s, 'vote_close': '21:00'})
    assert [svc.phase(early, *moment) for moment in (('2026-12-26', '22:00'), ('2026-12-27', '20:59'), ('2026-12-27', '21:00'))] == ['vote', 'vote', 'results']
    assert svc.clean_settings({'vote_close': '25:00'})['vote_close'] == ''


@pytest.mark.asyncio
async def test_letters_of_thanks_by_link_and_in_own_entries_after_release(env, monkeypatch):
    client, h = env
    database = contextlib.asynccontextmanager(client._transport.app.dependency_overrides[get_db])
    await _settings(client, h, APPLY_NOW)
    ids = [(await _apply(client, h, 'alice', n))['id'] for n in ('yard', 'pet')]
    async with database() as db:
        keys = [await svc.save_letter(db, i, b'%PDF-' + str(i).encode(), b'jpg' + str(i).encode(), b'small') for i in ids]
        assert await svc.save_letter(db, ids[0], b'%PDF-new', b'jpg', b'small') == keys[0]      # redrawn: the link stays

    own = (await client.get(BASE, headers=h['alice'])).json()['mine']['entries']
    assert [e['letter'] for e in own] == [None, None]                                 # not released yet
    # everyone sees the picture by the link; the PDF is only for the participant, whose page carries the code
    codes = {x['key']: x['code'] for x in (await client.get(f'{BASE}/letters/{keys[0]}', headers=h['alice'])).json()['letters']}
    for wrong in ('', '?code=' + codes[keys[1]], '?code=%D1%8F'):
        assert (await client.get(f'{BASE}/letters/{keys[0]}.pdf{wrong}')).status_code == 403
    for headers in ({}, h['bob']):
        assert 'code' not in (await client.get(f'{BASE}/letters/{keys[0]}', headers=headers)).json()['letters'][0]
    pdf = await client.get(f'{BASE}/letters/{keys[0]}.pdf?code={codes[keys[0]]}')
    assert pdf.content == b'%PDF-new' and pdf.headers['content-type'] == 'application/pdf'
    assert pdf.headers['content-disposition'].startswith('inline')
    assert (await client.get(f'{BASE}/letters/{keys[0]}.pdf?code={codes[keys[0]]}&download=1')).headers['content-disposition'].startswith('attachment')
    assert (await client.get(f'{BASE}/letters/{keys[1]}.jpg')).headers['content-type'] == 'image/jpeg'
    assert (await client.get(f'{BASE}/letters/{keys[1]}.jpg?small=1')).content == b'small'
    assert [x['key'] for x in (await client.get(f'{BASE}/letters/{keys[1]}')).json()['letters']] == [keys[1]]   # a stranger sees one
    found = (await client.get(f'{BASE}/letters/{keys[1]}', headers=h['alice'])).json()
    assert (await client.get(f'{BASE}/letters')).json() == {'letters': []}              # the gallery waits for the owner
    assert len((await client.get(f'{BASE}/letters?preview={keys[0]}')).json()['letters']) == 2
    assert [x['key'] for x in found['letters']] == [keys[1], keys[0]]                  # the opened one first
    assert '+7' not in str(found) and 'alice' not in str(found).lower()
    for bad in ('0' * 16, 'x' * 16):
        assert (await client.get(f'{BASE}/letters/{bad}')).status_code == 404
        assert (await client.get(f'{BASE}/letters/{bad}.pdf')).status_code == 404

    async with database() as db:
        await db.execute(svc.text("UPDATE contest_letters SET released_at = 'now'"))
        await db.execute(svc.text("UPDATE contest_entries SET status = 'published'"))
        await db.commit()
    own = (await client.get(BASE, headers=h['alice'])).json()['mine']['entries']
    assert [e['letter'] for e in own] == keys
    # the gallery: during voting no places, after it the winners come first
    async with database() as db:
        await db.execute(svc.text("INSERT INTO contest_votes (user_id, nomination, entry_id, day) VALUES ('bob', 'pet', :e, '2026-12-30')"), {'e': ids[1]})
        await db.commit()
    assert [x['place'] for x in (await client.get(f'{BASE}/letters')).json()['letters']] == [None, None]
    await _settings(client, h, {'apply_from': _day(-9), 'apply_to': _day(-7), 'vote_from': _day(-6), 'vote_to': _day(-1)})
    gallery = (await client.get(f'{BASE}/letters')).json()['letters']
    assert [(x['key'], x['place']) for x in gallery] == [(keys[1], 1), (keys[0], None)]
    assert 'alice' not in str(gallery).lower() and 'code' not in str(gallery)

    # the link previews: the letter itself in WhatsApp, a cover for the gallery
    from services import seo_renderer
    monkeypatch.setattr(seo_renderer.db_manager, 'async_session_maker', database)
    page = await seo_renderer.build_seo_page(f'/letter/{keys[0]}')
    assert (page.status_code, page.robots) == (200, 'noindex, nofollow') and page.image.endswith(f'/letters/{keys[0]}.jpg')
    assert (await seo_renderer.build_seo_page('/letter/' + '0' * 16)).status_code == 404
    page = await seo_renderer.build_seo_page('/spasibo')
    assert page.status_code == 200 and page.image.endswith('spasibo-cover.jpg')


@pytest.mark.asyncio
async def test_letter_of_the_draw_winner(env):
    client, h = env
    database = contextlib.asynccontextmanager(client._transport.app.dependency_overrides[get_db])
    async with database() as db:
        await svc.ensure_tables(db)
        await db.execute(svc.text("INSERT INTO contest_draw (id, user_id, tickets) VALUES (7, 'bob', 2)"))
        await db.execute(svc.text("UPDATE users SET name = 'Боб Иванов' WHERE id = 'bob'"))
        key = await svc.save_letter(db, -7, b'%PDF-win', b'jpg', b'small')
        await db.execute(svc.text("UPDATE contest_letters SET released_at = 'now'"))
        await db.commit()
    [shown] = (await client.get(f'{BASE}/letters')).json()['letters']
    assert (shown['key'], shown['title'], shown['nomination'], shown['place']) == (key, 'Боб', 'draw', None)   # no surname for strangers
    assert 'code' not in (await client.get(f'{BASE}/letters/{key}', headers=h['alice'])).json()['letters'][0]
    code = (await client.get(f'{BASE}/letters/{key}', headers=h['bob'])).json()['letters'][0]['code']
    assert (await client.get(f'{BASE}/letters/{key}.pdf?code={code}')).content == b'%PDF-win'
