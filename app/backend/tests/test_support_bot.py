"""WhatsApp support bot: answers, hands off to the owner, stays silent after the owner writes, ignores groups."""
import json
import os
from unittest.mock import patch

import httpx
import pytest

from services import support_bot

MODULES = {"food": True, "news": True, "transport": True, "directory": True, "business": True, "inspectors": True, "jobs": False}


def msg(body, *, chat="77011234567@c.us", from_me=False, mid=None, **extra):
    payload = {"id": mid or f"id-{body}-{from_me}", "from": "77004280280@c.us" if from_me else chat,
               "to": chat if from_me else "77004280280@c.us", "fromMe": from_me, "body": body,
               "_data": {"pushName": "Асия"}, **extra}
    return {"event": "message.any", "session": "default", "payload": payload}


MENU = [{"category": "Пиццы", "name": "Пепперони", "price": "3 200"}, {"category": "Пиццы", "name": "Маргарита", "price": "2 400"}]

DIRECTORY = [{"category": "Экстренные", "name": "Скорая помощь", "phone": "103", "whatsapp": "", "address": "", "hours": ""},
             {"category": "Медицина", "name": "Поликлиника №3", "phone": "+7 7212 00 00 00", "whatsapp": "", "address": "ул. Пример, 1", "hours": "8:00–20:00"}]


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    support_bot._chats.clear(); support_bot._seen_ids.clear(); support_bot._aliases.clear(); support_bot._muted_phones.clear()
    monkeypatch.setattr(support_bot, "REPLY_GRACE_SECONDS", 0)
    monkeypatch.setattr(support_bot, "_directory_cache", (float("inf"), DIRECTORY))
    monkeypatch.setattr(support_bot, "_menu_cache", (float("inf"), MENU))
    monkeypatch.setenv("WAHA_URL", "http://waha:3000"); monkeypatch.setenv("WAHA_API_KEY", "k")
    monkeypatch.setenv("NEWS_TELEGRAM_BOT_TOKEN", "1:t"); monkeypatch.setenv("NEWS_TELEGRAM_CHAT_ID", "555")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False); monkeypatch.delenv("WHISPER_URL", raising=False)


def transport(log, ai_text="Заказать еду можно здесь: https://www.sortirovka24.kz/food"):
    def handler(request):
        url = str(request.url)
        body = json.loads(request.content) if request.content and request.headers.get("content-type", "").startswith("application/json") else {}
        log.append((url, body))
        if "anthropic" in url:
            return httpx.Response(200, json={"content": [{"type": "text", "text": ai_text}]})
        if url.endswith("/sendText") or url.endswith("/sendSeen") or "telegram" in url:
            return httpx.Response(200, json={"ok": True, "result": {"message_id": 1}})
        return httpx.Response(404)
    return httpx.MockTransport(handler)


async def test_ai_answer_and_owner_takeover(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    log = []
    async with httpx.AsyncClient(transport=transport(log)) as client:
        out = await support_bot.handle_event(msg("как заказать еду?"), client, MODULES)
        assert out.action == "replied"
        ai = next(b for u, b in log if "anthropic" in u)
        assert ai["model"] == "claude-sonnet-5-5" and "DÄM ALEM" in ai["system"] and "Работа" not in ai["system"]
        sent = [b for u, b in log if u.endswith("/sendText")][-1]
        assert sent["chatId"] == "77011234567@c.us" and "/food" in sent["text"]
        # The bot's own reply echoes back as fromMe — must not mute the chat.
        assert (await support_bot.handle_event(msg(sent["text"], from_me=True, mid="echo"), client, MODULES)).action == "ignored"
        # The owner types from the phone → bot stays silent in this chat.
        assert (await support_bot.handle_event(msg("Здравствуйте, это Алемгер", from_me=True), client, MODULES)).action == "muted"
        assert (await support_bot.handle_event(msg("спасибо"), client, MODULES)).action == "muted"
        # Other chats are unaffected.
        assert (await support_bot.handle_event(msg("привет", chat="77019998877@c.us"), client, MODULES)).action == "replied"


async def test_handoff_notifies_owner_once(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    log = []
    async with httpx.AsyncClient(transport=transport(log, "Передал ваш вопрос оператору, он скоро ответит. [ОПЕРАТОР]")) as client:
        out = await support_bot.handle_event(msg("мой заказ не приехал"), client, MODULES)
        assert out.action == "handed_off" and "[ОПЕРАТОР]" not in out.reply
        tg = [b for u, b in log if "telegram" in u]
        assert len(tg) == 1 and "нужен оператор" in tg[0]["text"] and "+77011234567" in tg[0]["text"]
        await support_bot.handle_event(msg("ну что там?"), client, MODULES)
        assert len([b for u, b in log if "telegram" in u]) == 1  # not spammed


async def test_without_ai_key_greets_and_hands_off():
    log = []
    async with httpx.AsyncClient(transport=transport(log)) as client:
        hi = await support_bot.handle_event(msg("Здравствуйте"), client, MODULES)
        assert hi.action == "replied" and "/food" in hi.reply
        q = await support_bot.handle_event(msg("сколько стоит доставка?"), client, MODULES)
        assert q.action == "handed_off"


async def test_groups_status_duplicates_and_codes_ignored():
    log = []
    async with httpx.AsyncClient(transport=transport(log)) as client:
        assert (await support_bot.handle_event(msg("всем привет", chat="123-456@g.us"), client, MODULES)).action == "ignored"
        assert (await support_bot.handle_event(msg("x", chat="status@broadcast"), client, MODULES)).action == "ignored"
        assert (await support_bot.handle_event(msg("Ваш код для входа на «Сортировка 24»: 123456", from_me=True), client, MODULES)).action == "ignored"
        e = msg("привет", mid="same")
        assert (await support_bot.handle_event(e, client, MODULES)).action == "replied"
        assert (await support_bot.handle_event(e, client, MODULES)).action == "ignored"


async def test_voice_without_whisper_asks_for_text():
    log = []
    async with httpx.AsyncClient(transport=transport(log)) as client:
        out = await support_bot.handle_event(msg("", hasMedia=True, media={"url": "http://localhost:3000/api/files/a.oga", "mimetype": "audio/ogg; codecs=opus"}), client, MODULES)
        assert out.action == "replied" and "текстом" in out.reply


async def test_webhook_requires_key(monkeypatch):
    from fastapi import FastAPI
    from httpx import ASGITransport, AsyncClient
    from routers.support_bot import router
    monkeypatch.setenv("SUPPORT_BOT_HOOK_KEY", "secret")
    app = FastAPI(); app.include_router(router)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        assert (await c.post("/api/v1/support-bot/waha?key=wrong", json={})).status_code == 403
        with patch.object(support_bot, "handle_event") as h:
            assert (await c.post("/api/v1/support-bot/waha?key=secret", json={"event": "session.status"})).status_code == 200


async def test_prompt_knows_directory_dam_alem_and_consulting(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    log = []
    async with httpx.AsyncClient(transport=transport(log)) as client:
        await support_bot.handle_event(msg("телефон поликлиники?"), client, MODULES)
    system = next(b for u, b in log if "anthropic" in u)["system"]
    assert "[Медицина]" in system and "Поликлиника №3; тел. +7 7212 00 00 00; адрес ул. Пример, 1; часы 8:00–20:00" in system
    assert "+7 747 030 40 96" in system and "https://wa.me/77470304096" in system
    assert "живой консультант" in system and "не придумывай" in system


async def test_without_ai_dam_alem_question_gets_its_whatsapp():
    log = []
    async with httpx.AsyncClient(transport=transport(log)) as client:
        out = await support_bot.handle_event(msg("Как заказать в Дам Алем?"), client, MODULES)
    assert out.action == "replied" and "wa.me/77470304096" in out.reply and "/food" in out.reply


async def test_owner_reply_mutes_the_chat_even_when_whatsapp_uses_a_lid():
    """The customer writes from a phone id, the owner's reply goes to the customer's lid: still one chat."""
    log = []
    customer = msg("здравствуйте", chat="77011234567@c.us",
                   _data={"pushName": "Асия", "Info": {"Sender": "123456789@lid", "SenderAlt": "77011234567@s.whatsapp.net"}})
    owner = msg("Добрый день, это Алемгер", from_me=True, chat="123456789@lid")
    async with httpx.AsyncClient(transport=transport(log)) as client:
        assert (await support_bot.handle_event(customer, client, MODULES)).action == "replied"
        assert (await support_bot.handle_event(owner, client, MODULES)).action == "muted"
        assert (await support_bot.handle_event(msg("а сколько стоит?", mid="m2"), client, MODULES)).action == "muted"


async def test_bot_waits_and_stays_silent_if_the_owner_answers_first(monkeypatch):
    import asyncio
    monkeypatch.setattr(support_bot, "REPLY_GRACE_SECONDS", 0.2)
    log = []
    async with httpx.AsyncClient(transport=transport(log)) as client:
        waiting = asyncio.create_task(support_bot.handle_event(msg("вопрос"), client, MODULES))
        await asyncio.sleep(0.05)
        await support_bot.handle_event(msg("Сейчас отвечу", from_me=True), client, MODULES)
        assert (await waiting).action == "muted"
    assert not [u for u, _ in log if "sendText" in u]


async def test_a_burst_of_messages_gets_one_answer(monkeypatch):
    import asyncio
    monkeypatch.setattr(support_bot, "REPLY_GRACE_SECONDS", 0.2)
    log = []
    async with httpx.AsyncClient(transport=transport(log)) as client:
        first = asyncio.create_task(support_bot.handle_event(msg("привет", mid="a"), client, MODULES))
        await asyncio.sleep(0.05)
        second = await support_bot.handle_event(msg("как заказать еду?", mid="b"), client, MODULES)
        assert (await first).action == "ignored" and second.action == "replied"
    assert len([u for u, _ in log if "sendText" in u]) == 1


async def test_prompt_has_live_menu_and_human_tone(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    log = []
    async with httpx.AsyncClient(transport=transport(log)) as client:
        await support_bot.handle_event(msg("сколько стоит пепперони?"), client, MODULES)
    system = next(b for u, b in log if "anthropic" in u)["system"]
    assert "[Пиццы]" in system and "- Пепперони — 3 200 ₸" in system
    assert "как живой" in system and "честно скажи, что ты автоматический помощник" in system


async def test_photo_goes_to_the_ai_once(monkeypatch):
    import base64
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    log = []
    png = b"\x89PNG\r\n\x1a\nfake"

    def handler(request):
        url = str(request.url)
        if "/api/files/" in url:
            return httpx.Response(200, content=png)
        body = json.loads(request.content) if request.content and request.headers.get("content-type", "").startswith("application/json") else {}
        log.append((url, body))
        if "anthropic" in url:
            return httpx.Response(200, json={"content": [{"type": "text", "text": "Вижу скриншот — нажмите «Обновить»."}]})
        return httpx.Response(200, json={})

    photo = msg("что это за ошибка?", hasMedia=True,
                media={"url": "https://public.example/api/files/default/x.png", "mimetype": "image/png"})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        out = await support_bot.handle_event(photo, client, MODULES)
    assert out.action == "replied"
    sent = next(b for u, b in log if "anthropic" in u)["messages"][-1]["content"]
    assert sent[0]["type"] == "image" and sent[0]["source"]["data"] == base64.b64encode(png).decode()
    assert sent[1]["text"].startswith("[прислал фото]")
    assert isinstance(support_bot._chats[next(iter(support_bot._chats))].turns[0]["content"], str)  # history keeps text only


async def test_photo_then_text_burst_keeps_the_photo(monkeypatch):
    """«скриншот» and then «вот ошибка» a few seconds later: the one answer still sees the photo."""
    import asyncio
    import base64
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    monkeypatch.setattr(support_bot, "REPLY_GRACE_SECONDS", 0.2)
    log = []
    png = b"\x89PNG\r\n\x1a\nscreenshot"

    def handler(request):
        url = str(request.url)
        if "/api/files/" in url:
            return httpx.Response(200, content=png)
        body = json.loads(request.content) if request.content and request.headers.get("content-type", "").startswith("application/json") else {}
        log.append((url, body))
        if "anthropic" in url:
            return httpx.Response(200, json={"content": [{"type": "text", "text": "Вижу: «Не сохранено». Нажмите «Опубликовать» ещё раз."}]})
        return httpx.Response(200, json={})

    photo = msg("", mid="p", hasMedia=True, media={"url": "https://public.example/api/files/default/s.jpg", "mimetype": "image/jpeg"})
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        first = asyncio.create_task(support_bot.handle_event(photo, client, MODULES))
        await asyncio.sleep(0.05)
        second = await support_bot.handle_event(msg("Вот ошибка которую выдает", mid="t"), client, MODULES)
        assert (await first).action == "ignored" and second.action == "replied"
    calls = [b for u, b in log if "anthropic" in u]
    assert len(calls) == 1
    turns = calls[0]["messages"]
    with_photo = [t for t in turns if isinstance(t["content"], list)]
    assert len(with_photo) == 1 and with_photo[0]["content"][0]["source"]["data"] == base64.b64encode(png).decode()
    assert turns[-1]["content"] == "Вот ошибка которую выдает"
    chat = support_bot._chats[next(iter(support_bot._chats))]
    assert chat.images == [] and all(isinstance(t["content"], str) for t in chat.turns)


async def test_prompt_asks_for_plain_words_and_reads_the_photo():
    system = support_bot.system_prompt(MODULES)
    assert "простыми словами" in system and "Фото ты видишь сам" in system


async def test_without_the_ai_the_handoff_is_said_once_not_after_every_word():
    """The AI key broke: «Передал ваш вопрос оператору» once, then silence — the owner already got the question."""
    log = []
    async with httpx.AsyncClient(transport=transport(log)) as client:
        first = await support_bot.handle_event(msg("где мой заказ?"), client, MODULES)
        second = await support_bot.handle_event(msg("Хорошо"), client, MODULES)
        third = await support_bot.handle_event(msg("ок", mid="m3"), client, MODULES)
    assert first.action == "handed_off" and second.action == third.action == "muted"
    assert sum(url.endswith("/sendText") for url, _ in log) == 1


async def test_owner_writing_first_to_a_lid_mutes_the_customers_phone_chat():
    """The owner starts the chat («Доставка подъехала») to a lid; the customer answers «Хорошо» from the phone id."""
    log = []
    owner = msg("Доставка подъехала", from_me=True, chat="555000111@lid",
                _data={"Info": {"Chat": "555000111@lid", "RecipientAlt": "77057129274@s.whatsapp.net"}})
    async with httpx.AsyncClient(transport=transport(log)) as client:
        assert (await support_bot.handle_event(owner, client, MODULES)).action == "muted"
        answer = await support_bot.handle_event(msg("Хорошо", chat="77057129274@c.us"), client, MODULES)
    assert answer.action == "muted" and not any(url.endswith("/sendText") for url, _ in log)
