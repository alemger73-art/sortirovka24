"""Cut-offs by street: residents choose a street, the owner is asked once, only the people of the named streets hear of it."""
import asyncio

import pytest
from sqlalchemy import select

import models.taxi  # noqa: F401
from models.user_notifications import UserNotification
from routers import street_alerts as router
from services import news_agent, street_alerts as svc
from tests.test_useful import CARD, env  # noqa: F401

U = '/api/v1/useful'
S = '/api/v1/street-alerts/me'
LIGHT = {**CARD, 'title': 'Сегодня отключат свет', 'topic': 'utilities', 'poll': None, 'valid_until': '2099-01-01',
         'addresses': 'Лермонтова: чётные 38–64; Рабочий посёлок: Кемеровская 32, 34; ул. Огарева 5'}


@pytest.fixture
async def asked(env, monkeypatch):  # noqa: F811
    client, h = env
    client._transport.app.include_router(router.router)
    svc._ready.clear()
    sent = []

    async def owner_send(_client, kind, method, payload, **_):
        sent.append({'kind': kind, **payload})
        return {'ok': True}

    async def tg(*_args, **_kwargs):
        return {'ok': True}
    monkeypatch.setattr(news_agent, 'owner_send', owner_send)
    monkeypatch.setattr(news_agent, 'tg', tg)
    return client, h, sent


@pytest.mark.parametrize('street, addresses, hit', [
    ('Лермонтова', 'ул. Лермонтова 30', True),
    ('Огарёва', 'Огарева, 5', True),
    ('Рабочая', 'Рабочий посёлок, Кемеровская 32', False),
    ('Рабочая', 'Рабочая 90–102', True),
    ('Кемеровская', 'по Кемеровской 32, 34', True),
    ('Серова', 'Жекибаева 1, Беловой 3', False),
    ('Юная', 'Туюная 4', False),
])
def test_a_street_is_found_in_the_addresses(street, addresses, hit):
    assert svc.on_street(street, addresses) is hit


async def test_resident_chooses_changes_and_leaves_the_street(asked):
    c, h, _ = asked
    assert (await c.get(S)).status_code == 401
    assert (await c.get(S, headers=h['alice'])).json() == {'street': None, 'suggested': None}
    await c.put('/api/v1/neighbors/me', json={'kind': 'flat', 'street': 'ЖКБ', 'house': '135', 'entrance': 3, 'consent': True}, headers=h['alice'])
    assert (await c.get(S, headers=h['alice'])).json()['suggested'] == 'Жекибаева'
    assert (await c.put(S, json={'street': 'ул. лермонтова'}, headers=h['alice'])).json() == {'street': 'Лермонтова'}
    assert (await c.put(S, json={'street': 'огорева'}, headers=h['alice'])).json() == {'street': 'Огарёва'}
    assert (await c.put(S, json={'street': '??'}, headers=h['alice'])).status_code == 422
    assert (await c.delete(S, headers=h['alice'])).json() == {'street': None}
    assert (await c.get(S, headers=h['alice'])).json()['street'] is None


async def _publish(c, h, slug='svet', **changes):
    return await c.put(f'{U}/admin/{slug}', json={'card': {**LIGHT, **changes}, 'published': True}, headers=h['panel'])


async def _notices():
    from core.database import db_manager
    await asyncio.gather(*svc._tasks)
    async with db_manager.async_session_maker() as db:
        return (await db.scalars(select(UserNotification))).all()


async def _decide(data):
    from core.database import db_manager
    async with db_manager.async_session_maker() as db:
        return await svc.handle_callback(db, None, data, 1, {'message_id': 2})


async def test_owner_is_asked_once_and_only_the_named_street_hears(asked):
    c, h, sent = asked
    await c.put(S, json={'street': 'Лермонтова'}, headers=h['alice'])
    await c.put(S, json={'street': 'Рабочая'}, headers=h['bob'])
    assert (await _publish(c, h)).status_code == 200
    await _publish(c, h, summary='Исправили опечатку')
    assert len(sent) == 1 and 'Получат: 1 чел.' in sent[0]['text'] and 'Лермонтова' in sent[0]['text']
    assert await _notices() == []                                             # nothing goes out by itself
    yes = sent[0]['reply_markup']['inline_keyboard'][0][0]['callback_data']
    assert await _decide(yes) == 'Отправляем: 1 чел.'
    assert await _decide(yes) == 'Уже решено'
    [notice] = await _notices()
    assert (notice.user_id, notice.title, notice.path) == ('alice', LIGHT['title'], '/useful/svet')
    assert notice.body == 'В списке есть улица Лермонтова. Проверьте свой дом.'


async def test_refusal_sends_nothing_and_stale_or_foreign_cards_are_not_offered(asked):
    c, h, sent = asked
    await c.put(S, json={'street': 'Лермонтова'}, headers=h['alice'])
    await _publish(c, h, 'staryj', valid_until='2020-01-01')
    await _publish(c, h, 'drugoe', addresses='Жекибаева 5')
    await _publish(c, h, 'prazdnik', topic='events')
    await c.put(f'{U}/admin/chernovik', json={'card': LIGHT, 'published': False}, headers=h['panel'])
    assert sent == []
    await _publish(c, h)
    no = sent[0]['reply_markup']['inline_keyboard'][0][1]['callback_data']
    assert await _decide(no) == 'Не отправлено'
    assert await _decide(no.replace(':n:', ':y:')) == 'Уже решено'
    assert await _notices() == []


async def test_card_cancelled_before_the_answer_is_not_sent(asked):
    c, h, sent = asked
    await c.put(S, json={'street': 'Лермонтова'}, headers=h['alice'])
    await _publish(c, h)
    await c.patch(f'{U}/admin/svet/marks', json={'cancelled_note': 'Работы перенесли'}, headers=h['panel'])
    assert await _decide(sent[0]['reply_markup']['inline_keyboard'][0][0]['callback_data']) == 'Новость уже неактуальна'
    assert await _notices() == []


async def test_failed_question_is_repeated_on_the_next_save(asked, monkeypatch):
    c, h, sent = asked
    await c.put(S, json={'street': 'Лермонтова'}, headers=h['alice'])
    works = news_agent.owner_send

    async def broken(*_args, **_kwargs):
        raise RuntimeError('Telegram is away')
    monkeypatch.setattr(news_agent, 'owner_send', broken)
    assert (await _publish(c, h)).status_code == 200
    monkeypatch.setattr(news_agent, 'owner_send', works)
    await _publish(c, h)
    assert len(sent) == 1

