"""Contest entries reach the owner in Telegram with photos and buttons; a tap publishes or rejects and tells the participant."""
import pytest
from sqlalchemy import text

import models.user_notifications  # noqa: F401  (the participant is notified)
from services import contest_telegram, news_agent
from tests.test_contest import env, _apply, _settings, APPLY_NOW, BASE  # noqa: F401


@pytest.mark.asyncio
async def test_new_entry_goes_to_telegram_and_a_tap_publishes_it(env, monkeypatch):
    client, h = env
    monkeypatch.setenv("NEWS_TELEGRAM_BOT_TOKEN", "1:t"); monkeypatch.setenv("NEWS_TELEGRAM_CHAT_ID", "555")
    sent = []

    async def owner_send(_client, kind, method, payload, *a, files=None, **k):
        sent.append((kind, method, payload, files))
        return {"ok": True}
    monkeypatch.setattr(news_agent, "owner_send", owner_send)
    await _settings(client, h, APPLY_NOW)
    entry = await _apply(client, h, "alice", nomination="pet", title="Кот Тёма")

    kind, method, payload, files = sent[-1]
    assert kind == "ads" and method == "sendPhoto" and "photo" in files
    assert "Питомец" in payload["caption"] and "Кот Тёма" in payload["caption"]
    assert "Alice · +77000000000" in payload["caption"] and "ждёт проверки" in payload["caption"]
    assert payload["reply_markup"]["inline_keyboard"][0][0]["callback_data"] == f"ct:p:{entry['id']}"

    edits = []

    async def tg(_client, method, payload, *a, **k):
        edits.append((method, payload))
        return {"ok": True}
    monkeypatch.setattr(news_agent, "tg", tg)
    db_gen = client._transport.app.dependency_overrides  # the test app's database
    from core.database import get_db
    async for db in db_gen[get_db]():
        answer = await contest_telegram.handle_callback(db, None, f"ct:p:{entry['id']}", 555, {"message_id": 7, "photo": [{}]})
        method, edited = edits[-1]
        assert method == "editMessageCaption" and "Статус: <b>✅ опубликована</b>" in edited["caption"]
        summary = await contest_telegram.summary_text(db)
        assert "Питомец" in summary and "№%d «Кот Тёма»" % entry["id"] in summary and "голосов: 0" in summary and "+77000000000" in summary
        assert answer.startswith("Опубликовано")
        assert (await db.execute(text("SELECT status FROM contest_entries WHERE id = :i"), {"i": entry["id"]})).scalar() == "published"
        note = (await db.execute(text("SELECT title FROM user_notifications WHERE user_id = 'alice'"))).scalar()
        assert "опубликована" in note
        assert await contest_telegram.decide(db, entry["id"], True) == "Уже опубликована"
        assert (await contest_telegram.handle_callback(db, None, f"ct:r:{entry['id']}", 555, {"message_id": 7})).startswith("Отклонено")
        assert (await db.execute(text("SELECT reason FROM contest_entries WHERE id = :i"), {"i": entry["id"]})).scalar()
    assert edits[-1][0] == "editMessageText"   # a card without a photo gets its text rewritten
    page = (await client.get(BASE)).json()
    assert page["entries"] == []   # rejected again: hidden from the page
