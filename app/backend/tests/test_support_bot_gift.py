"""The «Сортировка 24» bot knows the New Year gift, the sender's own balance, and answers mailing replies on the Meta number."""
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest

from models.auth import User
from services import cloud_support, support_bot, registration_bonus as R
from services.whatsapp_ai_bot.config import get_whatsapp_config
from services.whatsapp_ai_bot.handler import handle_inbound_message
from tests.test_dam_order_workflow import env
from tests.test_google_checkout_history import login


def test_prompt_explains_the_gift_photos_and_the_persons_own_account():
    prompt = support_bot.system_prompt({"food": True}, account="- Бонусы на счёте сейчас: 10 300")
    assert "10 000 бонусов" in prompt and "до 20% стоимости еды" in prompt and "/cabinet" in prompt
    assert "/konkurs" in prompt and "/complaints" in prompt and "[прислал фото]" in prompt
    assert "10 300" in prompt and "его собственный аккаунт" in prompt
    assert "его собственный аккаунт" not in support_bot.system_prompt({"food": True})


@pytest.mark.asyncio
async def test_new_year_gift_account_note_by_the_senders_number(env, monkeypatch):
    _, maker, _, _ = env
    from core.database import db_manager
    monkeypatch.setattr(db_manager, "async_session_maker", maker)
    phone = "+7700" + str(uuid4().int)[:7]
    uid, _ = await login(maker, phone=phone, verified=True)
    async with maker() as db:
        await R.grant(db, await db.get(User, uid)); await db.commit()
    note = await support_bot.account_note(phone)
    assert "зарегистрирован" in note and "10 300" in note and "подарок 10 000 бонусов начислен" in note
    assert "ещё не зарегистрирован" in await support_bot.account_note("+77019990000")
    assert await support_bot.account_note("") == ""


def inbound(text, kind="text", mid=None):
    return SimpleNamespace(event_kind="message", message_id=mid or f"wamid.{uuid4().hex}", wa_id="77015550011",
                           message_type=kind, text=text)


@pytest.fixture
def cloud_on(monkeypatch):
    monkeypatch.delenv("WHATSAPP_BOT_ENABLED", raising=False)
    monkeypatch.setenv("WHATSAPP_ACCESS_TOKEN", "t"); monkeypatch.setenv("WHATSAPP_PHONE_NUMBER_ID", "1")
    monkeypatch.setenv("CLOUD_SUPPORT", "on")
    support_bot._chats.clear()
    cloud = MagicMock(); cloud.send_text = AsyncMock(return_value=True)
    return cloud


@pytest.mark.asyncio
async def test_mailing_reply_gets_the_support_brain_with_own_balance(cloud_on, monkeypatch):
    ask = AsyncMock(return_value="Бонусы уже на вашем счёте 🎁")
    monkeypatch.setattr(support_bot, "ask_ai", ask)
    for name in ("_modules", "_directory", "_menu"):
        monkeypatch.setattr(support_bot, name, AsyncMock(return_value={} if name == "_modules" else []))
    monkeypatch.setattr(support_bot, "account_note", AsyncMock(return_value="- Бонусы на счёте сейчас: 10 300"))
    await handle_inbound_message(MagicMock(), inbound("где мои бонусы?"), config=get_whatsapp_config(), cloud_client=cloud_on)
    assert cloud_on.send_text.await_args.kwargs == {"to_wa_id": "77015550011", "body": "Бонусы уже на вашем счёте 🎁"}
    assert ask.await_args.args[-1] == "- Бонусы на счёте сейчас: 10 300"
    support_bot.account_note.assert_awaited_with("+77015550011")


@pytest.mark.asyncio
async def test_mailing_reply_stop_and_media(cloud_on, monkeypatch):
    answer = AsyncMock(return_value="Готово: сообщения больше не придут.")
    monkeypatch.setattr(cloud_support.pos_bonus, "answer_stop", answer)
    db = MagicMock()
    await handle_inbound_message(db, inbound("Стоп"), config=get_whatsapp_config(), cloud_client=cloud_on)
    answer.assert_awaited_with(db, "+77015550011", True)
    await handle_inbound_message(db, inbound("", kind="image"), config=get_whatsapp_config(), cloud_client=cloud_on)
    assert cloud_on.send_text.await_args.kwargs["body"] == cloud_support.NOT_TEXT


@pytest.mark.asyncio
async def test_by_default_the_dam_alem_number_stays_silent_but_saves_stop(cloud_on, monkeypatch):
    monkeypatch.delenv("CLOUD_SUPPORT")
    saved = AsyncMock()
    monkeypatch.setattr(cloud_support.pos_bonus, "set_opt_out", saved)
    db = MagicMock(); db.commit = AsyncMock()
    await handle_inbound_message(db, inbound("привет"), config=get_whatsapp_config(), cloud_client=cloud_on)
    await handle_inbound_message(db, inbound("стоп"), config=get_whatsapp_config(), cloud_client=cloud_on)
    cloud_on.send_text.assert_not_awaited()
    saved.assert_awaited_once_with(db, "+77015550011", True)


@pytest.mark.asyncio
async def test_webhook_passes_mailing_replies_on_while_the_menu_bot_is_off(monkeypatch):
    from routers import whatsapp_webhook
    from services.whatsapp_ai_bot.handler import cloud_support_on
    monkeypatch.delenv("WHATSAPP_BOT_ENABLED", raising=False)
    monkeypatch.setenv("WHATSAPP_ACCESS_TOKEN", "t"); monkeypatch.setenv("WHATSAPP_PHONE_NUMBER_ID", "1")
    assert not cloud_support_on(get_whatsapp_config())
    monkeypatch.setenv("CLOUD_SUPPORT", "on")
    assert cloud_support_on(get_whatsapp_config())


@pytest.mark.asyncio
async def test_our_own_numbers_never_get_an_answer(cloud_on):
    msg = SimpleNamespace(event_kind="message", message_id="wamid.own", wa_id="77004280280", message_type="text", text="Вход")
    await handle_inbound_message(MagicMock(), msg, config=get_whatsapp_config(), cloud_client=cloud_on)
    cloud_on.send_text.assert_not_awaited()


@pytest.mark.asyncio
async def test_voice_note_reaches_the_ai_marked_as_a_transcript(monkeypatch):
    import httpx
    from tests.test_support_bot import msg, MODULES
    monkeypatch.setattr(support_bot, "REPLY_GRACE_SECONDS", 0)
    monkeypatch.setattr(support_bot, "transcribe", AsyncMock(return_value="Тіркелдім бірақ бонус келген жоқ"))
    ask = AsyncMock(return_value="Сәлем!")
    monkeypatch.setattr(support_bot, "ask_ai", ask)
    monkeypatch.setattr(support_bot, "send_text", AsyncMock(return_value=True))
    support_bot._chats.clear(); support_bot._seen_ids.clear()
    event = msg("", hasMedia=True, media={"mimetype": "audio/ogg; codecs=opus", "url": "http://waha/x.oga"})
    async with httpx.AsyncClient() as client:
        out = await support_bot.handle_event(event, client, MODULES)
    assert out.action == "replied"
    chat = ask.await_args.args[1]
    assert chat.turns[0]["content"] == "[голосовое, расшифровка] Тіркелдім бірақ бонус келген жоқ"
    assert "[голосовое, расшифровка]" in support_bot.system_prompt({"food": True})
