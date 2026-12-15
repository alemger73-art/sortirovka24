"""Partner shop WhatsApp bot: answers from the storefront, sends photos, places an order only after the
customer's «да», goes silent when the shop's staff write, and stays off unless the shop switched it on."""
import json

import time

import httpx
import pytest

from services import partner_shop, shop_wa_bot as B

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
    state = {"enabled": True, "orders": []}

    async def storefront(db, slug):
        return FRONT

    async def shop(db, slug, **kw):
        return {"wa_bot": {"enabled": state["enabled"], "facts": "Оплата: Kaspi QR, наличные"}}

    async def place_order(db, slug, body, user_id=None):
        state["orders"].append(body)
        return {"id": 77, "total": 7000}

    monkeypatch.setattr(partner_shop, "storefront", storefront)
    monkeypatch.setattr(partner_shop, "_shop", shop)
    monkeypatch.setattr(partner_shop, "place_order", place_order)
    from core.database import db_manager
    monkeypatch.setattr(db_manager, "async_session_maker", lambda: _Null())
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
    assert log == []


async def test_groups_are_ignored(bot):
    event = msg("всем привет")
    event["payload"]["from"] = "120363@g.us"
    async with transport([], []) as client:
        assert (await B.handle_event(event, client, "raketa")).action == "ignored"
