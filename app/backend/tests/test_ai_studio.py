"""ИИ-студия: hidden until switched on → top-up confirmed in Telegram → order paid by credits → fal runs it → refund on failure."""
import base64
import io
import json
from datetime import datetime, timedelta, timezone

import httpx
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
from models.logistics import LogisticsTask, CourierProfile  # noqa: F401
from models.food_shifts import FoodShift  # noqa: F401
import models.user_notifications  # noqa: F401  (residents are notified)
from routers import admin_auth, ai_studio
from services import ai_studio as svc
from services import fal_client

BASE = '/api/v1/ai-studio'
USERS = ('alice', 'bob')


def _photo(size=(640, 480)) -> str:
    from PIL import Image
    buf = io.BytesIO()
    Image.effect_noise(size, 60).convert('RGB').save(buf, 'JPEG', quality=90)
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
    app.include_router(ai_studio.router)
    app.dependency_overrides[get_db] = database
    svc._ready.clear()
    h = {u: {'Authorization': 'Bearer ' + create_access_token({'sub': u, 'role': 'user', 'jti': u + '-s'})} for u in USERS}
    h['panel'] = {'Authorization': 'Bearer ' + admin_auth._create_admin_jwt('stage-admin')}
    async with AsyncClient(transport=ASGITransport(app=app), base_url='http://test') as client:
        yield client, h, maker
    await engine.dispose()


class FakeFal:
    """fal's queue: every request completes at the second status check."""

    def __init__(self, fail_on=None):
        self.sent, self.checks, self.fail_on = [], {}, fail_on

    async def submit(self, client, endpoint, arguments):
        if endpoint == self.fail_on:
            raise fal_client.FalError('fal 422: image rejected')
        self.sent.append((endpoint, arguments))
        n = len(self.sent)
        return fal_client.Submitted(str(n), f'https://q/{n}/status', f'https://q/{n}')

    async def status(self, client, url):
        self.checks[url] = self.checks.get(url, 0) + 1
        return 'COMPLETED' if self.checks[url] >= 2 else 'IN_PROGRESS'

    async def result(self, client, url):
        endpoint = self.sent[int(url.rsplit('/', 1)[1]) - 1][0]
        if 'tts' in endpoint:
            return {'audio': {'url': 'https://fal/voice.mp3'}}
        if 'nano-banana' in endpoint:
            return {'images': [{'url': 'https://fal/card.jpg'}], 'description': ''}
        return {'video': {'url': 'https://fal/video.mp4'}}


def _downloads(request):
    if request.url.path.endswith('.jpg'):
        return httpx.Response(200, content=base64.b64decode(_photo((800, 1000)).split(',', 1)[1]))
    return httpx.Response(200, content=b'mp4')


@pytest.fixture
def fal(monkeypatch):
    fake = FakeFal()
    for name in ('submit', 'status', 'result'):
        monkeypatch.setattr(fal_client, name, getattr(fake, name))

    async def keep(client, job_id, url):
        return url
    monkeypatch.setattr(svc, '_keep_video', keep)
    return fake


async def _run(maker, times=8):
    async with httpx.AsyncClient(transport=httpx.MockTransport(_downloads)) as client:
        for _ in range(times):
            async with maker() as db:
                await svc.tick(db, client)


async def _open(client, h, **extra):
    r = await client.put(f'{BASE}/admin/settings', json={'enabled': True, 'welcome_credits': 0, **extra}, headers=h['panel'])
    assert r.status_code == 200, r.text


async def _topup(client, h, maker, user='alice', amount=3000):
    r = await client.post(f'{BASE}/topups', json={'amount': amount}, headers=h[user])
    assert r.status_code == 200, r.text
    async with maker() as db:
        assert 'Зачислено' in await svc.decide_topup(db, r.json()['id'], True)
    return r.json()


@pytest.mark.asyncio
async def test_hidden_until_switched_on(env):
    client, h, _ = env
    assert (await client.get(BASE, headers=h['alice'])).status_code == 404
    owner = await client.get(BASE, headers=h['panel'])
    assert owner.status_code == 200 and owner.json()['owner_test'] is True
    await _open(client, h)
    view = (await client.get(BASE, headers=h['alice'])).json()
    assert view['open'] and view['mine']['balance'] == 0
    assert [c['id'] for c in view['catalog']] == ['ded_moroz', 'animate', 'card']


@pytest.mark.asyncio
async def test_topup_is_credited_once_and_reject_credits_nothing(env):
    client, h, maker = env
    await _open(client, h)
    made = await _topup(client, h, maker)
    assert made['credits'] == 3300 and made['code'] == f"AI-{made['id']}"
    async with maker() as db:
        assert 'Уже отмечено' in await svc.decide_topup(db, made['id'], True)
        assert await svc.balance(db, 'alice') == 3300
    r = await client.post(f'{BASE}/topups', json={'amount': 1000}, headers=h['bob'])
    async with maker() as db:
        await svc.decide_topup(db, r.json()['id'], False)
        assert await svc.balance(db, 'bob') == 0
    assert (await client.post(f'{BASE}/topups', json={'amount': 777}, headers=h['bob'])).status_code == 400


@pytest.mark.asyncio
async def test_ded_moroz_runs_voice_then_avatar(env, fal):
    client, h, maker = env
    await _open(client, h)
    order = {'template': 'ded_moroz', 'params': {'name': 'Эльнара', 'gender': 'girl', 'deed': 'help', 'wish': 'много друзей'}}
    assert (await client.post(f'{BASE}/orders', json=order, headers=h['alice'])).status_code == 400   # no credits yet
    await _topup(client, h, maker)
    job = (await client.post(f'{BASE}/orders', json=order, headers=h['alice'])).json()
    assert job['status'] == 'queued' and job['cost'] == 1990
    await _run(maker)
    done = (await client.get(f"{BASE}/orders/{job['id']}", headers=h['alice'])).json()
    assert done['status'] == 'done' and done['result_url'] == 'https://fal/video.mp4'
    (tts, voice), (avatar, video) = fal.sent
    assert 'tts' in tts and 'Эльнара' in voice['text'] and 'помогала маме и папе' in voice['text']
    assert video['audio_url'] == 'https://fal/voice.mp3' and video['image_url'].startswith('data:image/jpeg;base64,')
    async with maker() as db:
        assert await svc.balance(db, 'alice') == 3300 - 1990


@pytest.mark.asyncio
async def test_card_gets_caption_and_only_results_are_public(env, fal):
    client, h, maker = env
    await _open(client, h)
    await _topup(client, h, maker)
    key = (await client.post(f'{BASE}/photos', json={'image': _photo()}, headers=h['alice'])).json()['key']
    assert (await client.get(f'{BASE}/files/{key}.jpg')).status_code == 404            # a resident's photo is private
    assert (await client.get(f'{BASE}/files/{key}.jpg', headers=h['alice'])).status_code == 200
    no_consent = {'template': 'card', 'params': {'photo': key, 'caption': 'С Новым годом!'}}
    assert (await client.post(f'{BASE}/orders', json=no_consent, headers=h['alice'])).status_code == 400
    stolen = {'template': 'card', 'params': {'photo': key, 'consent': True}}
    assert (await client.post(f'{BASE}/orders', json=stolen, headers=h['bob'])).status_code == 400
    job = (await client.post(f'{BASE}/orders', json={'template': 'card', 'params': {'photo': key, 'consent': True, 'style': 'fireworks',
                                                                                       'caption': 'С Новым годом, Сортировка!'}}, headers=h['alice'])).json()
    await _run(maker)
    done = (await client.get(f"{BASE}/orders/{job['id']}", headers=h['alice'])).json()
    assert done['status'] == 'done' and done['result_url'].startswith('/api/v1/ai-studio/files/')
    image = await client.get(done['result_url'].replace('/api/v1/ai-studio', BASE))
    assert image.status_code == 200 and image.headers['content-type'] == 'image/jpeg'
    assert fal.sent[0][1]['image_urls'][0].startswith('data:image/jpeg')


@pytest.mark.asyncio
async def test_failed_generation_returns_credits(env, fal):
    client, h, maker = env
    fal.fail_on = 'fal-ai/kling-video/v2.5-turbo/pro/image-to-video'
    await _open(client, h)
    await _topup(client, h, maker, amount=1000)
    key = (await client.post(f'{BASE}/photos', json={'image': _photo()}, headers=h['alice'])).json()['key']
    job = (await client.post(f'{BASE}/orders', json={'template': 'animate', 'params': {'photo': key, 'consent': True}},
                             headers=h['alice'])).json()
    async with maker() as db:
        assert await svc.balance(db, 'alice') == 10
    await _run(maker, 2)
    view = (await client.get(BASE, headers=h['alice'])).json()
    assert view['mine']['jobs'][0]['status'] == 'failed' and view['mine']['balance'] == 1000
    async with maker() as db:
        reasons = [r[0] for r in (await db.execute(text("SELECT reason FROM ai_ledger WHERE user_id = 'alice' ORDER BY id"))).all()]
    assert reasons == ['topup', 'order', 'refund']


@pytest.mark.asyncio
async def test_bad_words_and_names_are_refused(env):
    client, h, maker = env
    await _open(client, h)
    await _topup(client, h, maker)
    for params in ({'name': 'Вася123'}, {'name': 'Вася', 'wish': 'иди нахуй'}, {'name': 'Вася', 'wish': 'смотри https://x.kz'}):
        r = await client.post(f'{BASE}/orders', json={'template': 'ded_moroz', 'params': params}, headers=h['alice'])
        assert r.status_code == 400, params


@pytest.mark.asyncio
async def test_owner_tests_for_free_while_closed(env, fal, monkeypatch):
    client, h, maker = env

    class Owner:
        id = 'alice'

    async def as_alice(db, authorization):
        return Owner if authorization == h['panel']['Authorization'] else None
    monkeypatch.setattr(ai_studio, 'resolve_account_user', as_alice)
    job = (await client.post(f'{BASE}/orders', json={'template': 'ded_moroz', 'params': {'name': 'Алемгер'}}, headers=h['panel'])).json()
    assert job['cost'] == 0
    await _run(maker)
    async with maker() as db:
        row = (await db.execute(text('SELECT status, provider FROM ai_jobs'))).first()
    assert row.status == 'done' and json.loads(row.provider)['outputs']['voice']


def test_card_caption_fits_the_width():
    raw = base64.b64decode(_photo((600, 800)).split(',', 1)[1])
    out = svc.caption_card(raw, 'С Новым годом и Рождеством, дорогие соседи!')
    from PIL import Image
    assert Image.open(io.BytesIO(out)).size == (600, 800)


@pytest.mark.asyncio
async def test_free_prompt_is_checked_priced_and_run(env, fal, monkeypatch):
    client, h, maker = env
    await _open(client, h)
    await _topup(client, h, maker)
    seen = []

    async def check(prompt, with_photo, client=None):
        seen.append((prompt, with_photo))
        if 'Токаев' in prompt:
            return svc.ai_prompt.Verdict(False, 'Реальных людей рисовать нельзя.')
        return svc.ai_prompt.Verdict(True, prompt_en='a fox in a snowy forest, cinematic')
    monkeypatch.setattr(svc.ai_prompt, 'check', check)
    view = (await client.get(BASE, headers=h['alice'])).json()
    veo = next(m for m in view['models'] if m['id'] == 'veo')
    assert veo['prices']['8']['audio'] > veo['prices']['8']['silent'] > veo['prices']['4']['silent']

    bad = await client.post(f'{BASE}/orders', json={'template': 'free', 'params': {'model': 'kling', 'prompt': 'Токаев танцует'}}, headers=h['alice'])
    assert bad.status_code == 400 and 'Реальных' in bad.json()['detail']
    job = (await client.post(f'{BASE}/orders', json={'template': 'free', 'params': {
        'model': 'veo', 'prompt': 'лиса в снежном лесу', 'aspect': '9:16', 'duration': 4, 'audio': True}}, headers=h['alice'])).json()
    assert job['cost'] == veo['prices']['4']['audio'] and job['title'] == 'Veo 3.1 Fast' and job['kind'] == 'video'
    await _run(maker)
    endpoint, args = fal.sent[0]
    assert endpoint == 'fal-ai/veo3.1/fast' and args == {'prompt': 'a fox in a snowy forest, cinematic', 'duration': '4s', 'resolution': '720p',
                                                          'generate_audio': True, 'aspect_ratio': '9:16'}

    key = (await client.post(f'{BASE}/photos', json={'image': _photo()}, headers=h['alice'])).json()['key']
    pic = (await client.post(f'{BASE}/orders', json={'template': 'free', 'params': {
        'model': 'nano-banana', 'prompt': 'сделай зиму', 'refs': [key], 'consent': True}}, headers=h['alice'])).json()
    await _run(maker)
    assert fal.sent[1][0] == 'fal-ai/nano-banana/edit' and fal.sent[1][1]['image_urls'][0].startswith('data:image/jpeg')
    done = (await client.get(f"{BASE}/orders/{pic['id']}", headers=h['alice'])).json()
    assert done['status'] == 'done' and done['result_url'].startswith('/api/v1/ai-studio/files/')
    result_key = done['result_url'].rsplit('/', 1)[1][:-4]
    up = (await client.post(f'{BASE}/orders', json={'template': 'free', 'params': {'model': 'upscale', 'refs': [result_key], 'consent': True}},
                            headers=h['alice'])).json()
    assert up['status'] == 'queued' and seen[-1] == ('сделай зиму', True)   # an upscale has no prompt to check
    other = await client.post(f'{BASE}/orders', json={'template': 'free', 'params': {'model': 'upscale', 'refs': [result_key], 'consent': True}},
                              headers=h['bob'])
    assert other.status_code == 400


@pytest.mark.asyncio
async def test_preset_redraws_then_animates_and_can_be_a_cover(env, fal):
    client, h, maker = env
    await _open(client, h)
    await _topup(client, h, maker)
    view = (await client.get(BASE, headers=h['alice'])).json()
    rider = next(p for p in view['presets'] if p['id'] == 'steppe-rider')
    portrait = next(p for p in view['presets'] if p['id'] == 'business-headshot')
    assert rider['kind'] == 'video' and portrait['kind'] == 'image' and rider['price'] > portrait['price']
    key = (await client.post(f'{BASE}/photos', json={'image': _photo()}, headers=h['alice'])).json()['key']
    assert (await client.post(f'{BASE}/orders', json={'template': 'preset', 'params': {'preset': 'steppe-rider', 'photo': key}},
                              headers=h['alice'])).status_code == 400     # no consent
    job = (await client.post(f'{BASE}/orders', json={'template': 'preset', 'params': {'preset': 'steppe-rider', 'photo': key, 'consent': True}},
                             headers=h['alice'])).json()
    assert job['cost'] == rider['price'] and job['title'] == 'Всадник в степи' and job['kind'] == 'video'
    await _run(maker)
    (edit, redraw), (animate, motion) = fal.sent
    assert edit == 'fal-ai/nano-banana/edit' and 'steppe' in redraw['prompt'] and redraw['image_urls'][0].startswith('data:image/jpeg')
    assert 'image-to-video' in animate and motion['image_url'] == 'https://fal/card.jpg'
    done = (await client.get(f"{BASE}/orders/{job['id']}", headers=h['alice'])).json()
    assert done['status'] == 'done' and done['result_url'] == 'https://fal/video.mp4'

    pic = (await client.post(f'{BASE}/orders', json={'template': 'preset', 'params': {'preset': 'business-headshot', 'photo': key, 'consent': True}},
                             headers=h['alice'])).json()
    await _run(maker)
    url = (await client.get(f"{BASE}/orders/{pic['id']}", headers=h['alice'])).json()['result_url']
    assert url.startswith('/api/v1/ai-studio/files/')
    assert (await client.put(f'{BASE}/admin/cover', json={'preset': 'business-headshot', 'job_id': pic['id']}, headers=h['alice'])).status_code == 403
    r = await client.put(f'{BASE}/admin/cover', json={'preset': 'business-headshot', 'job_id': pic['id']}, headers=h['panel'])
    assert r.status_code == 200 and r.json()['covers']['business-headshot'] == url
    async with maker() as db:
        assert (await db.execute(text("SELECT kind FROM ai_files WHERE key = :k"), {'k': url.rsplit('/', 1)[1][:-4]})).scalar() == 'cover'
    view = (await client.get(BASE)).json()
    assert next(p for p in view['presets'] if p['id'] == 'business-headshot')['cover'] == url


@pytest.mark.asyncio
async def test_welcome_present_once_and_progress_steps(env, fal):
    client, h, maker = env
    await _open(client, h, welcome_credits=60)
    first = (await client.get(BASE, headers=h['bob'])).json()
    assert first['welcome'] == 60 and first['mine']['balance'] == 60
    again = (await client.get(BASE, headers=h['bob'])).json()
    assert again['welcome'] == 0 and again['mine']['balance'] == 60
    key = (await client.post(f'{BASE}/photos', json={'image': _photo()}, headers=h['bob'])).json()['key']
    job = (await client.post(f'{BASE}/orders', json={'template': 'preset', 'params': {'preset': 'kazakh-costume', 'photo': key, 'consent': True}},
                             headers=h['bob'])).json()
    assert job['cost'] == 60 and job['progress'] == {'steps': ['Рисуем образ'], 'step': 0, 'eta': 25}
    rider = (await client.post(f'{BASE}/orders', json={'template': 'preset', 'params': {'preset': 'steppe-rider', 'photo': key, 'consent': True}},
                               headers=h['bob']))
    assert rider.status_code == 400 and 'Не хватает' in rider.json()['detail']   # the present covers one photo template only
    async with maker() as db:
        await svc.save_settings(db, {'welcome_credits': 0})
    assert (await client.get(BASE, headers=h['alice'])).json()['welcome'] == 0


@pytest.mark.asyncio
async def test_owner_commands_in_telegram(env):
    from services import ai_studio_telegram as bot
    client, h, maker = env
    async with maker() as db:
        assert 'скрыта' in await bot.answer(db, [])
        assert 'открыта' in await bot.answer(db, ['открыть'])
        assert (await svc.get_settings(db))['enabled'] is True
        assert '×3' in await bot.answer(db, ['наценка', '3'])
        assert 'от 1 до 10' in await bot.answer(db, ['наценка', '50'])
        assert '+500' in await bot.answer(db, ['подарить', '8 (700) 000-00-01', '500'])
        assert await svc.balance(db, 'bob') == 500
        assert 'Не нашёл' in await bot.answer(db, ['подарить', '87779998877', '500'])
        assert 'Команды' in await bot.answer(db, ['что-то'])
    assert bot.is_command({'text': '/ai наценка 2'}) and not bot.is_command({'text': '/konkurs'})


@pytest.mark.asyncio
async def test_owner_phone_sees_the_closed_studio_and_tests_free(env, fal):
    client, h, maker = env
    assert (await client.get(BASE, headers=h['bob'])).status_code == 404
    async with maker() as db:
        await svc.save_settings(db, {'testers': ['+7 (700) 000-00-01']})   # bob's phone
    view = await client.get(BASE, headers=h['bob'])
    assert view.status_code == 200 and view.json()['owner_test'] is True and view.json()['free'] is True
    job = (await client.post(f'{BASE}/orders', json={'template': 'ded_moroz', 'params': {'name': 'Алемгер'}}, headers=h['bob'])).json()
    assert job['cost'] == 0
    assert (await client.get(BASE, headers=h['alice'])).status_code == 404
