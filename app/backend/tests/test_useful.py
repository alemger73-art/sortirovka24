"""«Полезно знать»: editors publish cards, residents read them, vote once and discuss them in «Вся Сортировка»."""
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
from routers import admin_auth, neighbors, useful
from services import neighbors as nb, useful as svc

B = '/api/v1/useful'
USERS = ('alice', 'bob')
CARD = {
    'title': 'Прогулы в школе сверяют с полицией',
    'summary': 'Новые правила учёта детей и травли в школах',
    'badge': 'с 21 ноября',
    'changes': ['Списки прогульщиков сверяют с полицией до 10-го числа', 'Травлю регистрируют за 1 рабочий день'],
    'actions': ['Сохраняйте справки о пропусках'],
    'phones': [{'number': '111', 'label': 'права детей'}, {'number': '150', 'label': 'телефон доверия'}],
    'source': {'title': 'Приказ Минпросвещения от 02.11.2026', 'url': 'https://www.zakon.kz/'},
    'poll': {'question': 'Как вы относитесь?', 'options': ['Правильно', 'Перебор', 'Не знаю']},
}


@pytest.fixture
async def env(monkeypatch):
    import os
    from sqlalchemy import text as sql
    engine = create_async_engine(os.getenv('NB_TEST_PG') or 'sqlite+aiosqlite:///:memory:')
    async with engine.begin() as conn:
        if os.getenv('NB_TEST_PG'):
            await conn.execute(sql('DROP SCHEMA public CASCADE'))
            await conn.execute(sql('CREATE SCHEMA public'))
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as db:
        db.add_all([User(id=u, name=u.title(), phone=f'+7700{i:07d}', role='user', status='active', is_active=True)
                    for i, u in enumerate(USERS)] + [AdminCredentials(username='stage-admin', password_hash='x', is_active=True)])
        await db.flush()
        for uid in USERS:
            db.add(UserSession(user_id=uid, token_jti=uid + '-s', is_active=True, expires_at=datetime.now(timezone.utc) + timedelta(hours=1)))
        await db.commit()

    async def database():
        async with maker() as db:
            yield db
    app = FastAPI()
    app.include_router(useful.router)
    app.include_router(neighbors.router)
    app.dependency_overrides[get_db] = database
    svc._ready.clear()
    nb._ready.clear()
    from core.database import db_manager
    monkeypatch.setattr(db_manager, 'async_session_maker', maker)
    h = {u: {'Authorization': 'Bearer ' + create_access_token({'sub': u, 'role': 'user', 'jti': u + '-s'})} for u in USERS}
    h['panel'] = {'Authorization': 'Bearer ' + admin_auth._create_admin_jwt('stage-admin')}
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
        yield client, h


async def test_only_admins_save_and_drafts_stay_hidden(env):
    c, h = env
    assert (await c.put(f'{B}/admin/skip-school', json={'card': CARD}, headers=h['alice'])).status_code in (401, 403)
    assert (await c.put(f'{B}/admin/Плохой', json={'card': CARD}, headers=h['panel'])).status_code == 422
    saved = (await c.put(f'{B}/admin/skip-school', json={'card': CARD, 'published': False}, headers=h['panel'])).json()
    assert saved['discussion_post_id'] is None
    assert (await c.get(B)).json()['items'] == []
    assert (await c.get(f'{B}/skip-school')).status_code == 404
    assert [x['slug'] for x in (await c.get(f'{B}/admin', headers=h['panel'])).json()['items']] == ['skip-school']


async def test_publication_opens_one_district_discussion(env):
    c, h = env
    first = (await c.put(f'{B}/admin/skip-school', json={'card': CARD, 'published': True}, headers=h['panel'])).json()
    again = (await c.put(f'{B}/admin/skip-school', json={'card': {**CARD, 'summary': 'Исправлено'}, 'published': True},
                         headers=h['panel'])).json()
    assert first['discussion_post_id'] and again['discussion_post_id'] == first['discussion_post_id']
    teaser = (await c.get(B)).json()['items'][0]
    assert teaser['title'] == CARD['title'] and teaser['badge'] == 'с 21 ноября' and 'changes' not in teaser
    card = (await c.get(f'{B}/skip-school')).json()
    assert card['summary'] == 'Исправлено' and card['phones'][0]['number'] == '111'
    # the discussion shows in «Вся Сортировка» from «Сортировка 24», and residents can answer it
    await c.put('/api/v1/neighbors/me', json={'kind': 'flat', 'street': 'ЖКБ', 'house': '135', 'entrance': 3, 'flat': '41', 'consent': True},
                headers=h['alice'])
    feed = (await c.get('/api/v1/neighbors/feed', params={'district': True}, headers=h['alice'])).json()['items']
    post = next(p for p in feed if p['id'] == first['discussion_post_id'])
    assert post['author']['name'] == 'Сортировка 24' and 'skip-school' in post['body']
    reply = await c.post(f"/api/v1/neighbors/posts/{post['id']}/comments", json={'body': 'Правильное решение'}, headers=h['alice'])
    assert reply.status_code in (200, 201)


async def test_residents_vote_once_and_can_change_their_mind(env):
    c, h = env
    await c.put(f'{B}/admin/skip-school', json={'card': CARD, 'published': True}, headers=h['panel'])
    assert (await c.post(f'{B}/skip-school/vote', json={'choice': 0})).status_code == 401
    assert (await c.post(f'{B}/skip-school/vote', json={'choice': 7}, headers=h['alice'])).status_code == 400
    await c.post(f'{B}/skip-school/vote', json={'choice': 0}, headers=h['alice'])
    await c.post(f'{B}/skip-school/vote', json={'choice': 1}, headers=h['bob'])
    res = (await c.post(f'{B}/skip-school/vote', json={'choice': 1}, headers=h['alice'])).json()
    assert res == {'counts': [0, 2, 0], 'total': 2, 'mine': 1}
    anonymous = (await c.get(f'{B}/skip-school')).json()['poll_results']
    assert anonymous == {'counts': [0, 2, 0], 'total': 2, 'mine': None}


async def test_card_pages_have_their_own_title_picture_and_404(env):
    from services.seo_renderer import build_seo_page
    c, h = env
    await c.put(f'{B}/admin/skip-school', json={'card': {**CARD, 'image_url': '/useful/skip-school.webp'}, 'published': True}, headers=h['panel'])
    await c.put(f'{B}/admin/draft-card', json={'card': CARD, 'published': False}, headers=h['panel'])
    listing = await build_seo_page('/useful')
    assert listing.status_code == 200 and '/useful/skip-school' in listing.body and 'draft-card' not in listing.body
    card = await build_seo_page('/useful/skip-school')
    assert card.status_code == 200 and card.title.startswith(CARD['title']) and card.image.endswith('/useful/skip-school.webp')
    assert (await build_seo_page('/useful/draft-card')).status_code == 404
    assert (await build_seo_page('/useful/nothing')).status_code == 404


NOW = datetime.now(timezone.utc)
SOON, PAST = (NOW + timedelta(days=1)).isoformat(), (NOW - timedelta(minutes=1)).isoformat()


async def _publish(c, h, slug, **card):
    res = await c.put(f'{B}/admin/{slug}', json={'card': {**CARD, **card}, 'published': True}, headers=h['panel'])
    assert res.status_code == 200, res.text
    return res.json()


async def _mark(c, h, slug, **marks):
    res = await c.patch(f'{B}/admin/{slug}/marks', json=marks, headers=h['panel'])
    assert res.status_code == 200, res.text
    return res.json()


async def _feed(c, **params):
    res = await c.get(f'{B}/feed', params=params)
    assert res.status_code == 200, res.text
    return res.json()


def _slugs(page):
    return [i['slug'] for i in page['items']]


async def test_feed_pages_do_not_repeat_and_reach_every_card(env):
    c, h = env
    for i in range(7):
        await _publish(c, h, f'card-{i}', title=f'Новость номер {i}')
    seen, before = [], ''
    while True:
        page = await _feed(c, limit=3, before=before)
        seen += _slugs(page)
        assert page['total'] == 7
        before = page['next']
        if not before:
            break
    assert len(seen) == len(set(seen)) == 7


async def test_one_pinned_card_stands_apart_and_ends_by_itself(env):
    c, h = env
    for slug in ('bus', 'park', 'rink'):
        await _publish(c, h, slug)
    await _mark(c, h, 'bus', pin_until=SOON, topic='transport')
    await _mark(c, h, 'park', pin_until=PAST)
    page = await _feed(c)
    assert page['pinned']['slug'] == 'bus' and 'bus' not in _slugs(page) and 'park' in _slugs(page)
    chosen = await _feed(c, topics='transport')
    assert chosen['pinned'] is None and _slugs(chosen) == ['bus']
    await _mark(c, h, 'bus', pin_until=None)
    page = await _feed(c)
    assert page['pinned'] is None and 'bus' in _slugs(page)


async def test_urgent_card_leads_the_feed_until_its_term_and_keeps_its_marks(env):
    c, h = env
    await _publish(c, h, 'water', addresses='Лермонтова, 54–60')
    await _publish(c, h, 'other')
    assert (await _feed(c))['urgent'] == []
    before = (await _feed(c))['stamp']
    await _mark(c, h, 'water', urgent_until=SOON, topic='utilities')
    page = await _feed(c)
    assert [u['slug'] for u in page['urgent']] == ['water'] and _slugs(page) == ['other'] and page['stamp'] != before
    assert page['urgent'][0]['addresses'] == 'Лермонтова, 54–60'
    assert (await _feed(c, topics='events'))['urgent'] == []
    again = await _publish(c, h, 'water', addresses='Лермонтова, 54–62')  # the text saved again without marks
    assert again['urgent_until'] and again['topic'] == 'utilities' and again['edited_at']
    await _mark(c, h, 'water', urgent_until=PAST)
    page = await _feed(c)
    assert page['urgent'] == [] and 'water' in _slugs(page)


async def test_topics_unite_and_search_reads_the_whole_text(env):
    c, h = env
    await _publish(c, h, 'bus', topic='transport', title='Автобусы в праздники')
    await _publish(c, h, 'park', topic='events', title='Ёлка в парке', body='Начало у Дворца культуры.')
    await _publish(c, h, 'old', title='Старая памятка')
    assert set(_slugs(await _feed(c, topics='transport,events'))) == {'bus', 'park'}
    assert len(_slugs(await _feed(c, topics='nonsense'))) == 3
    assert _slugs(await _feed(c, q='ДВОРЦА культ')) == ['park']
    assert _slugs(await _feed(c, q='елка')) == ['park']
    assert _slugs(await _feed(c, q='автобусы', topics='events')) == []


async def test_saved_cards_keep_their_order_and_skip_missing(env):
    c, h = env
    await _publish(c, h, 'one-card')
    await _publish(c, h, 'two-card')
    res = await c.get(f'{B}/saved', params={'slugs': 'two-card,gone,one-card'})
    assert _slugs(res.json()) == ['two-card', 'one-card']


async def test_closed_poll_shows_results_and_takes_no_votes(env):
    c, h = env
    await _publish(c, h, 'poll-card')
    assert (await c.post(f'{B}/poll-card/vote', json={'choice': 0}, headers=h['alice'])).status_code == 200
    await _publish(c, h, 'poll-card', poll={**CARD['poll'], 'closes_at': PAST})
    assert (await c.post(f'{B}/poll-card/vote', json={'choice': 1}, headers=h['bob'])).status_code == 400
    card = (await c.get(f'{B}/poll-card')).json()
    assert card['poll_open'] is False and card['poll_results']['total'] == 1


async def test_marks_are_for_editors_and_cancelled_card_leads_to_its_update(env):
    c, h = env
    await _publish(c, h, 'concert')
    await _publish(c, h, 'concert-moved')
    assert (await c.patch(f'{B}/admin/concert/marks', json={'topic': 'events'}, headers=h['alice'])).status_code in (401, 403)
    assert (await c.patch(f'{B}/admin/concert/marks', json={'update_slug': 'nothing'}, headers=h['panel'])).status_code == 422
    assert (await c.patch(f'{B}/admin/concert/marks', json={'pin_until': '2027-01-01T10:00:00'}, headers=h['panel'])).status_code == 422
    await _mark(c, h, 'concert', cancelled_note='Перенесли из-за ветра', update_slug='concert-moved')
    card = (await c.get(f'{B}/concert')).json()
    assert card['cancelled_note'] == 'Перенесли из-за ветра' and card['update_slug'] == 'concert-moved'
    assert 'edited_at' not in card


async def test_card_needs_some_text_and_a_free_address(env):
    c, h = env
    empty = {'title': 'Пустая новость', 'changes': []}
    assert (await c.put(f'{B}/admin/empty', json={'card': empty}, headers=h['panel'])).status_code == 422
    assert (await c.put(f'{B}/admin/feed', json={'card': CARD}, headers=h['panel'])).status_code == 422
    saved = await _publish(c, h, 'program-card', changes=[], program=[{'time': '02:00', 'title': 'Фейерверк'}], event_at='2027-01-01T02:00:00+05:00')
    assert saved['event_at'].startswith('2026-12-31T21:00')
