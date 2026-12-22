"""Partner shop WhatsApp bot: answers from the storefront, sends photos, places an order only after the
customer's «да», goes silent when the shop's staff write, and stays off unless the shop switched it on."""
import json
import time

import httpx
import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from services import partner_shop, shop_wa_bot as B, shop_wa_store

FRONT = {"slug": "raketa", "name": "Ракета", "headline": "Салюты", "hours": "10:00–20:00", "phone": "+7 747 520 61 80",
         "whatsapp": "", "delivery_note": "", "min_order": 6000, "notice": "", "adult_only": True,
         "delivery": [{"name": "Сортировка", "price": "бесплатно"}], "categories": ["Сеты"],
         "products": [{"sku": "s1", "category": "Сеты", "name": "Сет «Праздник»", "price": 7000,
                       "image": "/api/v1/shops/photos/a.jpg", "description": "3 салюта"},
                      {"sku": "s2", "category": "Сеты", "name": "Сет «Мини»", "price": 2000, "image": "/partners/x.webp",
                       "description": ""}]}


def msg(body, *, from_me=False, mid=None, ts=1000.0):
    chat = "77015556677@c.us"
    return {"event": "message.any", "payload": {"id": mid or f"m-{body}-{from_me}-{ts}", "from": "77475206180@c.us" if from_me else chat,
                                                "to": chat if from_me else "77475206180@c.us", "fromMe": from_me, "body": body,
                                                "timestamp": ts, "_data": {"pushName": "Айгерим"}}}


@pytest.fixture
def bot(monkeypatch):
    B._chats.clear(); B._seen.clear()
    monkeypatch.setenv("WAHA_API_KEY", "k"); monkeypatch.setenv("WAHA_RAKETA_URL", "http://waha-raketa:3000")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "a"); monkeypatch.delenv("NEWS_TELEGRAM_BOT_TOKEN", raising=False)
    state = {"enabled": True, "orders": [], "testers": [], "history": []}

    async def storefront(db, slug):
        return FRONT

    async def shop(db, slug, **kw):
        return {"wa_bot": {"enabled": state["enabled"], "facts": "Оплата: Kaspi QR, наличные", "test_phones": state["testers"],
                           "auto_greeting": "Здравствуйте! Вас приветствует", "followup_hours": state.get("followup_hours", 0)}}

    async def place_order(db, slug, body, user_id=None):
        state["orders"].append(body)
        return {"id": 77, "total": 7000}

    monkeypatch.setattr(partner_shop, "storefront", storefront)
    monkeypatch.setattr(partner_shop, "_shop", shop)
    monkeypatch.setattr(partner_shop, "place_order", place_order)
    from core.database import db_manager
    monkeypatch.setattr(db_manager, "async_session_maker", lambda: _Null())
    engine = create_async_engine("sqlite+aiosqlite://")
    sessions = async_sessionmaker(engine)

    async def real_db():
        return sessions()

    monkeypatch.setattr(shop_wa_store, "_db", real_db)
    monkeypatch.setattr(shop_wa_store, "_ready", False)
    B.HISTORY = state["history"]
    B.SAVED = state.setdefault("saved", {})
    return state


class _Null:
    async def __aenter__(self):
        return None

    async def __aexit__(self, *a):
        return False


def transport(log, script):
    def handler(request):
        url = str(request.url)
        body = json.loads(request.content) if request.content else {}
        log.append((url, body))
        if "anthropic" in url:
            return httpx.Response(200, json={"content": script.pop(0)})
        if url.split("?")[0].endswith("/messages"):
            return httpx.Response(200, json=B.HISTORY)
        if url.split("?")[0].endswith("/api/contacts"):
            return httpx.Response(200, json={"id": "x", "name": B.SAVED.get(str(request.url.params.get("contactId")), ""), "pushname": "x"})
        return httpx.Response(201, json={"id": f"sent-{len(log)}"})
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def sent_texts(log):
    return [b["text"] for u, b in log if u.endswith("/sendText")]


async def test_it_answers_and_sends_only_real_photos(bot):
    log = []
    script = [[{"type": "tool_use", "id": "t1", "name": "send_photos", "input": {"skus": ["s1", "s2", "nope"]}}],
              [{"type": "text", "text": "Вот наши сеты 🎆"}]]
    async with transport(log, script) as client:
        out = await B.handle_event(msg("что есть?"), client, "raketa")
    assert out.reply == "Вот наши сеты 🎆"
    images = [b for u, b in log if u.endswith("/sendImage")]
    assert len(images) == 1 and images[0]["file"]["url"] == "http://app:8000/api/v1/shops/photos/a.jpg"
    assert "7 000 ₸" in images[0]["caption"]                      # the price comes from the catalog, not the AI
    prompt = next(b for u, b in log if "anthropic" in u)["system"]
    assert "[s1] Сет «Праздник» — 7 000 ₸" in prompt and "Kaspi QR" in prompt


async def test_the_order_is_placed_only_after_the_customers_yes(bot):
    log = []
    script = [[{"type": "tool_use", "id": "t1", "name": "prepare_order",
                "input": {"items": [{"sku": "s1", "qty": 1}], "name": "Айгерим", "address": "Мануильского 5"}}],
              [{"type": "text", "text": "Итог: 7 000 ₸. Ответьте «Да», чтобы оформить."}]]
    async with transport(log, script) as client:
        await B.handle_event(msg("хочу сет праздник"), client, "raketa")
        assert bot["orders"] == []
        out = await B.handle_event(msg("да", ts=1010.0), client, "raketa")
    assert out.action == "order_created" and "№77" in out.reply
    order = bot["orders"][0]
    assert order["items"] == [{"sku": "s1", "qty": 1}] and order["phone"] == "+77015556677" and order["zone"] == "Сортировка"


async def test_below_minimum_is_refused_to_the_ai(bot):
    chat = B.Chat(phone="+77015556677")
    out = B.prepare_order(FRONT, chat, {"items": [{"sku": "s2", "qty": 1}], "name": "А", "address": "Б"})
    assert out.startswith("Ошибка") and "6 000 ₸" in out and chat.pending is None


async def test_staff_typing_silences_the_bot(bot):
    log = []
    async with transport(log, []) as client:
        now = time.time()
        assert (await B.handle_event(msg("Сейчас подскажу", from_me=True, ts=now), client, "raketa")).action == "staff_seen"
        assert (await B.handle_event(msg("ок", ts=now + 60), client, "raketa")).action == "muted"
    assert sent_texts(log) == []


async def test_off_unless_the_shop_switched_it_on(bot):
    bot["enabled"] = False
    log = []
    async with transport(log, []) as client:
        assert (await B.handle_event(msg("привет"), client, "raketa")).action == "ignored"
    assert [u for u, b in log if "/send" in u or "anthropic" in u] == []      # it may look, never speak


async def test_groups_are_ignored(bot):
    event = msg("всем привет")
    event["payload"]["from"] = "120363@g.us"
    async with transport([], []) as client:
        assert (await B.handle_event(event, client, "raketa")).action == "ignored"


async def test_without_the_ai_the_customer_still_gets_prices_and_photos(bot, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    calls = []

    async def staff(*a, **kw):
        calls.append(a[-1])
        return "ok"

    monkeypatch.setattr(B, "call_staff", staff)
    log = []
    async with transport(log, []) as client:
        out = await B.handle_event(msg("какие сеты есть?"), client, "raketa")
    assert "Сет «Праздник» — 7 000 ₸" in out.reply and "/shop/raketa" in out.reply
    assert [b["caption"] for u, b in log if u.endswith("/sendImage")] == ["Сет «Праздник» — 7 000 ₸"]   # the .webp one goes as text only
    assert calls and "какие сеты" in calls[0]



async def test_a_manager_who_wrote_before_a_restart_still_keeps_the_bot_out(bot):
    bot["history"].append({"id": "by-hand", "fromMe": True, "body": "Сейчас посмотрю", "timestamp": time.time() - 600})
    log = []
    async with transport(log, []) as client:
        assert (await B.handle_event(msg("а есть фонтаны?", ts=time.time()), client, "raketa")).action == "muted"
    assert sent_texts(log) == []


async def test_a_manager_on_a_hidden_number_chat_silences_the_bot(bot):
    """WhatsApp now hides numbers (…@lid): the shop's own message names the chat in «from» and leaves «to» empty."""
    lid = "117062200082578@lid"
    customer = {"event": "message.any", "payload": {"id": "c1", "from": lid, "fromMe": False, "body": "а доставка есть?",
                                                    "timestamp": time.time(), "_data": {"pushName": "Дима"}}}
    manager = {"event": "message.any", "payload": {"id": "a1", "from": lid, "to": None, "fromMe": True, "source": "app",
                                                   "body": "Да, привезём к 14:00", "timestamp": time.time()}}
    later = dict(customer, payload=dict(customer["payload"], id="c2", body="а во сколько?"))
    log = []
    async with transport(log, [[{"type": "text", "text": "Есть доставка 🚚"}]]) as client:
        assert (await B.handle_event(customer, client, "raketa")).action == "replied"
        assert (await B.handle_event(manager, client, "raketa")).action == "staff_seen"
        assert (await B.handle_event(later, client, "raketa")).action == "muted"
    assert B.chat_of(manager["payload"]) == lid
    assert B.chat_of({"fromMe": True, "from": "77475206180@c.us", "to": "77015556677@c.us"}) == "77015556677@c.us"


async def test_the_bots_own_echo_does_not_silence_it(bot):
    log = []
    script = [[{"type": "tool_use", "id": "t1", "name": "send_photos", "input": {"skus": ["s1"]}}],
              [{"type": "text", "text": "Вот 🎆"}]]
    async with transport(log, script) as client:
        await B.handle_event(msg("покажите", ts=time.time()), client, "raketa")
        echo = msg("Сет «Праздник» — 7 000 ₸", from_me=True, ts=time.time())       # WhatsApp reports the photo back
        assert (await B.handle_event(echo, client, "raketa")).action == "ignored"
        reply_echo = msg("Вот 🎆", from_me=True, mid="sent-3", ts=time.time())
        assert (await B.handle_event(reply_echo, client, "raketa")).action == "ignored"


async def test_a_manager_writing_mid_answer_stops_the_reply(bot):
    log = []
    chat_id = "77015556677@c.us"

    def handler(request):
        url = str(request.url)
        log.append((url, json.loads(request.content) if request.content else {}))
        if "anthropic" in url:
            B._chats[("raketa", chat_id)].muted_until = time.time() + 3600   # the manager typed while the AI thought
            return httpx.Response(200, json={"content": [{"type": "text", "text": "Ответ бота"}]})
        if url.split("?")[0].endswith("/messages"):
            return httpx.Response(200, json=[])
        return httpx.Response(201, json={"id": "x"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        out = await B.handle_event(msg("сколько стоит?", ts=time.time()), client, "raketa")
    assert out.action == "muted_late" and sent_texts(log) == []


async def test_while_off_it_notes_the_manager_and_answers_only_testers(bot):
    bot["enabled"], bot["testers"] = False, ["+7 701 555 66 77"]
    log = []
    async with transport(log, [[{"type": "text", "text": "Тест ок"}]]) as client:
        assert (await B.handle_event(msg("тест", ts=time.time()), client, "raketa")).reply == "Тест ок"
        assert (await B.handle_event(msg("Отвечу сам", from_me=True, ts=time.time()), client, "raketa")).action == "staff_seen"
    assert await shop_wa_store.muted_until("raketa", "77015556677@c.us") > time.time()
    bot["testers"] = []
    other = msg("привет", ts=time.time())
    other["payload"]["from"] = "77019998877@c.us"
    async with transport([], []) as client:
        assert (await B.handle_event(other, client, "raketa")).action == "ignored"



async def test_people_saved_in_the_shop_phone_are_never_answered(bot):
    """The shop's number is also personal: family and suppliers are saved contacts, the bot leaves them alone."""
    bot["saved"]["77015556677@c.us"] = "Жена"
    log = []
    async with transport(log, []) as client:
        assert (await B.handle_event(msg("Комп у тебя?", ts=time.time()), client, "raketa")).action == "ignored"
    assert sent_texts(log) == []


async def test_an_old_customer_gets_the_bot_once_the_owner_is_quiet(bot):
    """An unsaved number the owner answered weeks ago is a returning customer: the bot answers again."""
    bot["history"].append({"id": "by-hand", "fromMe": True, "body": "Есть, приезжайте", "timestamp": time.time() - 20 * 86400})
    async with transport([], [[{"type": "text", "text": "Снова здравствуйте 🎆"}]]) as client:
        assert (await B.handle_event(msg("а сеты остались?", ts=time.time()), client, "raketa")).reply == "Снова здравствуйте 🎆"


async def test_a_tester_is_answered_even_from_a_saved_number(bot):
    bot["saved"]["77015556677@c.us"] = "Алемгер"
    bot["testers"] = ["+7 701 555 66 77"]
    async with transport([], [[{"type": "text", "text": "Тест ок"}]]) as client:
        assert (await B.handle_event(msg("тест", ts=time.time()), client, "raketa")).reply == "Тест ок"


async def test_a_testers_word_lifts_the_managers_hold_and_others_cannot(bot):
    """The owner tests from a number the manager talks to: «тест» brings the bot back, a customer's message does not."""
    bot["testers"] = ["+7 701 555 66 77"]
    bot["history"].append({"id": "by-hand", "fromMe": True, "body": "Хорошо понял", "timestamp": time.time() - 60})
    async with transport([], [[{"type": "text", "text": "Тест ок"}]]) as client:
        assert (await B.handle_event(msg("как дела", ts=time.time()), client, "raketa")).action == "muted"
        assert (await B.handle_event(msg("Тест: есть салюты?", ts=time.time()), client, "raketa")).reply == "Тест ок"
    bot["testers"] = []
    B._chats.clear()
    async with transport([], []) as client:
        assert (await B.handle_event(msg("тест", ts=time.time()), client, "raketa")).action == "muted"


async def test_a_customers_photo_is_shown_to_the_ai(bot):
    """A customer sends a picture of the firework he wants: the AI sees the picture, not a note that it cannot."""
    log = []
    photo = msg("", ts=time.time())
    photo["payload"].update(hasMedia=True, media={"url": "http://localhost:3000/api/files/p.jpeg", "mimetype": "image/jpeg"})
    async with transport(log, [[{"type": "text", "text": "Это похоже на «Корсар 3» 🎆"}]]) as client:
        assert (await B.handle_event(photo, client, "raketa")).reply == "Это похоже на «Корсар 3» 🎆"
    asked = [b for u, b in log if "anthropic" in u][0]["messages"][-1]["content"]
    assert asked[0]["type"] == "image" and asked[0]["source"]["media_type"] == "image/jpeg"
    assert any(u.startswith("http://waha-raketa:3000/api/files/p.jpeg") for u, _ in log)


async def test_a_quiet_customer_is_asked_once_whether_he_chose(bot):
    """Three hours after the bot's answer, in the daytime, the customer gets one gentle question — and only one."""
    bot["followup_hours"] = 3
    noon = 1797490800.0   # 17.12.2026 12:00 in Karaganda
    async with transport([], [[{"type": "text", "text": "Вот три салюта 🎆"}]]) as client:
        assert (await B.handle_event(msg("что есть до 20 тысяч?", ts=noon - 3 * 3600 - 60), client, "raketa")).action == "replied"
    chat = B._chats[("raketa", "77015556677@c.us")]
    chat.bot_at = noon - 3 * 3600 - 30
    log = []
    async with transport(log, []) as client:
        assert await B.send_followups(client, now=noon - 3600) == 0          # too soon
        assert await B.send_followups(client, now=noon) == 1
        assert await B.send_followups(client, now=noon + 600) == 0          # once
    assert sent_texts(log) == ["Айгерим, удалось что-нибудь выбрать? 🎆 Если остались вопросы по салютам, доставке или оплате, "
                               "пишите, помогу подобрать и оформить заказ."]


async def test_no_reminder_at_night_after_an_order_a_manager_or_when_switched_off(bot):
    noon, night = 1797490800.0, 1797490800.0 + 11 * 3600   # 12:00 and 23:00 in Karaganda
    chat = B._chat("raketa", "77015556677@c.us")
    chat.bot_at, chat.last_in_ts = noon - 4 * 3600, noon - 4 * 3600 - 60
    assert B.followup_due(chat, noon, 3) and not B.followup_due(chat, night, 3)
    chat.ordered = True
    assert not B.followup_due(chat, noon, 3)
    chat.ordered, chat.muted_until = False, noon + 3600
    assert not B.followup_due(chat, noon, 3)
    chat.muted_until, chat.last_in_ts = 0, noon - 3600   # the customer wrote after the bot: he is talking, not quiet
    assert not B.followup_due(chat, noon, 3)
    chat.last_in_ts = noon - 4 * 3600 - 60
    async with transport([], []) as client:
        assert await B.send_followups(client, now=noon) == 0   # followup_hours not set: off


async def test_the_business_greeting_is_not_a_person(bot):
    bot["history"].append({"id": "greet", "fromMe": True, "body": "Здравствуйте! Вас приветствует магазин «РАКЕТА»!",
                           "timestamp": time.time() - 60})
    log = []
    async with transport(log, [[{"type": "text", "text": "Подберём салют 🎆"}]]) as client:
        greet = msg("Здравствуйте! Вас приветствует магазин «РАКЕТА»!", from_me=True, ts=time.time())
        assert (await B.handle_event(greet, client, "raketa")).action == "ignored"
        assert (await B.handle_event(msg("есть салюты?", ts=time.time()), client, "raketa")).reply == "Подберём салют 🎆"



async def test_a_manager_answer_holds_the_bot_for_half_a_day_only(bot):
    """A new customer the manager took over gets the bot back the next day; a people's chat never does."""
    now = time.time()
    async with transport([], []) as client:
        await B.handle_event(msg("Отвечу сам", from_me=True, ts=now), client, "raketa")
    held = B._chats[("raketa", "77015556677@c.us")].muted_until - now
    assert 11 * 3600 < held <= 12 * 3600


async def test_after_a_restart_a_bot_chat_is_held_12_hours_and_a_people_chat_for_good(bot):
    await shop_wa_store.mark_sent("raketa", "bot-1")
    bot["history"][:] = [{"id": "bot-1", "fromMe": True, "body": "Подберём салют", "timestamp": time.time() - 20 * 3600},
                         {"id": "asset", "fromMe": True, "body": "Привезём в 8", "timestamp": time.time() - 13 * 3600}]
    log = []
    async with transport(log, [[{"type": "text", "text": "Снова на связи"}]]) as client:
        assert (await B.handle_event(msg("а завтра?", ts=time.time()), client, "raketa")).reply == "Снова на связи"



async def test_another_bot_cannot_keep_it_talking(bot):
    """Two auto-answering numbers would talk forever: after 8 answers in ten minutes the bot stops in that chat."""
    log = []
    script = [[{"type": "text", "text": f"Ответ {i}"}] for i in range(12)]
    outcomes = []
    async with transport(log, script) as client:
        for i in range(12):
            B._chats.get(("raketa", "77015556677@c.us"), B.Chat()).replies_at[:] = [
                t - 61 for t in B._chats.get(("raketa", "77015556677@c.us"), B.Chat()).replies_at]  # spread over minutes
            long = f"Спасибо, всё понятно! Со своей стороны я передал вопрос оператору портала, он напишет здесь же по партнёрству и рекламе. {i}" * 2
            outcomes.append((await B.handle_event(msg(long, ts=time.time()), client, "raketa")).action)
    assert outcomes.count("replied") == 8 and "loop_stopped" in outcomes


async def test_a_lively_customer_writing_short_is_not_taken_for_a_bot(bot):
    """A customer asking a dozen short questions in ten minutes keeps getting answers."""
    script = [[{"type": "text", "text": f"Ответ {i}"}] for i in range(12)]
    outcomes = []
    async with transport([], script) as client:
        for i in range(12):
            chat = B._chats.get(("raketa", "77015556677@c.us"), B.Chat())
            chat.replies_at[:] = [t - 61 for t in chat.replies_at]
            outcomes.append((await B.handle_event(msg(f"а петарды барма {i}", ts=time.time()), client, "raketa")).action)
    assert outcomes.count("replied") == 12


async def test_a_photo_is_not_sent_twice_in_one_chat(bot):
    chat = B.Chat()
    log = []
    async with transport(log, []) as client:
        await B.send_photos(client, "raketa", "77015556677@c.us", chat, FRONT, [FRONT["products"][0]["sku"]])
        out = await B.send_photos(client, "raketa", "77015556677@c.us", chat, FRONT, [FRONT["products"][0]["sku"]])
    assert len([u for u, _ in log if u.endswith("/sendImage")]) == 1 and "повторно не отправлены" in out


async def test_our_own_bot_numbers_are_never_answered(bot):
    event = msg("Передал вопрос живому человеку")
    event["payload"]["from"] = "77004280280@c.us"
    async with transport([], []) as client:
        assert (await B.handle_event(event, client, "raketa")).action == "ignored"



async def test_a_promised_manager_is_really_called_and_only_once(bot, monkeypatch):
    calls = []
    real = B.call_staff

    async def staff(client, slug, chat_id, chat, front, reason):
        calls.append(reason)
        chat.staff_called = time.time()
        return "ok"

    monkeypatch.setattr(B, "call_staff", staff)
    script = [[{"type": "text", "text": "Менеджер ответит здесь по опту 🙂"}], [{"type": "text", "text": "Менеджер ответит здесь."}]]
    async with transport([], script) as client:
        await B.handle_event(msg("а оптом дешевле?", ts=time.time()), client, "raketa")
    assert calls == ["а оптом дешевле?"]
    chat = B._chats[("raketa", "77015556677@c.us")]
    assert "уже позван" in await real(None, "raketa", "77015556677@c.us", chat, FRONT, "ещё раз")   # no second Telegram call


async def test_a_customer_is_asked_whether_he_chose_at_most_once_a_week(bot):
    """He writes again the next day and goes quiet again: no second «удалось выбрать?» — not even after a restart."""
    bot["followup_hours"] = 3
    noon = 1797490800.0
    chat = B._chat("raketa", "77015556677@c.us")
    chat.bot_at, chat.last_in_ts = noon - 4 * 3600, noon - 4 * 3600 - 60
    log = []
    async with transport(log, []) as client:
        assert await B.send_followups(client, now=noon) == 1
        day = noon + 86400
        chat.bot_at, chat.last_in_ts = day - 4 * 3600, day - 4 * 3600 - 60
        assert await B.send_followups(client, now=day) == 0
        B._chats.clear()                               # restart: memory is gone, the database remembers
        again = B._chat("raketa", "77015556677@c.us")
        again.bot_at, again.last_in_ts = day - 4 * 3600, day - 4 * 3600 - 60
        assert await B.send_followups(client, now=day) == 0
        week = noon + 8 * 86400
        again.bot_at, again.last_in_ts = week - 4 * 3600, week - 4 * 3600 - 60
        assert await B.send_followups(client, now=week) == 1
    assert len(sent_texts(log)) == 2


def test_no_reminder_in_a_chat_handed_to_the_manager_or_with_a_saved_contact(bot):
    noon = 1797490800.0
    chat = B._chat("raketa", "77015556677@c.us")
    chat.bot_at, chat.last_in_ts = noon - 4 * 3600, noon - 4 * 3600 - 60
    assert B.followup_due(chat, noon, 3)
    chat.staff_called = noon - 4 * 3600
    assert not B.followup_due(chat, noon, 3)
    chat.staff_called, chat.saved = 0.0, True
    assert not B.followup_due(chat, noon, 3)
