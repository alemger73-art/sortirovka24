"""WhatsApp bot of a partner shop (its own number, its own WAHA server): answers from the shop's live
storefront on Сортировка 24, sends product photos, and takes orders.

Safety rules (enforced here, not by the AI):
  * prices, goods and photos come only from the storefront; the AI cannot invent a product;
  * the AI only *prepares* an order; it is placed after the customer's own «да» to that summary,
    through the storefront's normal checkout (so it reaches the shop's Telegram and the cabinet);
  * the bot talks to customers, never to people saved in the shop phone's contacts (family, suppliers, people the
    owner knows); when a person from the shop has written in a chat, the bot stays out of it for 12 hours after
    that message — even mid-answer,
    even across restarts (kept in the database), even before the bot was switched on;
  * the bot only answers people who wrote first — it never starts a chat.

The shop switches it on in its settings: {"wa_bot": {"enabled": true, "facts": "…"}}. While it is off,
"test_phones": ["+7…"] lets only those numbers talk to it. "auto_greeting": the start of the WhatsApp Business
greeting, so that automatic message is not taken for a person.
"""

from __future__ import annotations

import asyncio
import base64
import html
import logging
import os
import re
import time
from dataclasses import dataclass, field
from typing import Any, Optional

import httpx

from services import partner_shop, shop_wa, shop_wa_store
from services.dam_wa_bot import _kz_phone, _phone_from, is_yes, special_text

logger = logging.getLogger(__name__)

HISTORY_EXCHANGES = 12
HISTORY_TTL = 48 * 3600
MUTE_AFTER_STAFF = 12 * 3600    # a person from the shop answered a new customer: the bot waits till the day is over
FOLLOWUP_TEXT = "{hello}удалось что-нибудь выбрать? 🎆 Если остались вопросы по салютам, доставке или оплате, пишите, помогу подобрать и оформить заказ."
FOLLOWUP_HOURS_LOCAL = range(10, 21)   # Karaganda time: nobody is woken by a shop
FOLLOWUP_EVERY = 7 * 86400             # one «удалось выбрать?» per customer a week, however often he writes
TEST_WORD = re.compile(r"\s*тест", re.IGNORECASE)   # a tester's message that starts with «тест» lifts the manager's hold
PEOPLES_CHAT = 365 * 86400      # chats the shop had before the bot (family, suppliers, regulars) are never the bot's
HISTORY_LOOKBACK = 50           # messages checked when a chat is first seen
LOOP_LIMIT = 6             # bot replies per chat per minute
RUN_LIMIT = 8              # bot replies per chat in 10 minutes: more looks like another bot on the other side ...
LONG_IN = 150              # ... but only when the other side writes long messages too: a lively customer writes short
OUR_BOTS = {"+77004280280", "+77470304096"}   # Сортировка 24 and DAM ALEM numbers answer automatically
MAX_PER_HOUR = 40          # bot replies per chat per hour
MAX_TOOL_ROUNDS = 5
MAX_PHOTOS = 6
CONFIRM_MINUTES = 30
STAFF_CALL_EVERY = 30 * 60  # one Telegram call per chat per half hour is enough
PROMISED_MANAGER = re.compile(r"менеджер\w*\s+(?:уже\s+)?(?:вызван|позван|подключ|ответит|свяж|напиш|перезвон)|передал\w*\s+(?:ваш\s+)?(?:вопрос|заказ|заявку)", re.I)
FALLBACK_PHOTOS = 4          # photos sent with the price list when the AI is unavailable
INTERNAL_APP = "http://app:8000"   # WAHA fetches product photos from the app directly
NO_RE = re.compile(r"^\s*(нет|не надо|отмена|отменить|жоқ|жок|no)\b", re.I)


@dataclass
class Chat:
    history: list[list[dict[str, Any]]] = field(default_factory=list)
    sent_ids: list[str] = field(default_factory=list)
    sent: list[str] = field(default_factory=list)
    replies_at: list[float] = field(default_factory=list)
    recent: list[float] = field(default_factory=list)
    muted_until: float = 0.0
    last_in_ts: float = 0.0
    staff_seen: Optional[dict[str, Any]] = None
    pending: Optional[dict[str, Any]] = None   # order summary waiting for the customer's «да»
    name: str = ""
    phone: str = ""
    updated: float = 0.0
    warmed: bool = False      # mute state loaded from the database and WhatsApp history
    staff_called: float = 0.0  # last time the manager was called to this chat
    saved: Optional[bool] = None  # the number is in the shop phone's contacts (family, suppliers, people it knows)
    bot_at: float = 0.0        # when the bot last answered the customer
    nudged_at: float = 0.0     # when the bot last asked a quiet customer whether he chose
    ordered: bool = False
    photos: list[str] = field(default_factory=list)   # products whose photo this chat already got
    long_in: list[float] = field(default_factory=list)  # when the other side sent a long message (bots write long)


def muted(chat: Chat) -> bool:
    return time.time() < chat.muted_until


_chats: dict[tuple[str, str], Chat] = {}
_seen: dict[str, float] = {}


def _chat(slug: str, chat_id: str) -> Chat:
    now = time.time()
    chat = _chats.setdefault((slug, chat_id), Chat())
    if now - chat.updated > HISTORY_TTL:
        chat.history, chat.pending = [], None
    chat.updated = now
    return chat


def _duplicate(message_id: str) -> bool:
    now = time.time()
    for key, at in list(_seen.items()):
        if now - at > 3600:
            _seen.pop(key, None)
    if not message_id or message_id in _seen:
        return bool(message_id)
    _seen[message_id] = now
    return False


def money(value: Any) -> str:
    return f"{int(value):,}".replace(",", " ") + " ₸"


# ── the shop's knowledge ────────────────────────────────────────────────────

def bot_settings(shop: dict[str, Any]) -> dict[str, Any]:
    value = shop.get("wa_bot")
    return value if isinstance(value, dict) else {}


def catalog_text(front: dict[str, Any]) -> str:
    lines = []
    for category in front["categories"]:
        lines.append(f"\n## {category}")
        for p in front["products"]:
            if p["category"] == category:
                about = re.sub(r"\s+", " ", str(p.get("description") or "")).strip()
                lines.append(f"- [{p['sku']}] {p['name']} — {money(p['price'])}" + (f". {about[:300]}" if about else ""))
    return "\n".join(lines).strip()


def system_prompt(front: dict[str, Any], facts: str, name: str, chat_phone: str = "") -> str:
    slug = front["slug"]
    zones = "; ".join(f"{z['name']} — {z.get('price') or 'по договорённости'}" for z in front["delivery"]) or "уточняет менеджер"
    known = [f"Название: «{front.get('name') or slug}». {front.get('headline') or ''}".strip(),
             f"Витрина с ценами и заказом: {shop_wa.SITE}/shop/{slug}",
             f"Часы работы: {front.get('hours') or 'уточняет менеджер'}",
             f"Телефон / WhatsApp: {front.get('phone') or front.get('whatsapp') or 'этот номер'}",
             f"Доставка: {zones}. {front.get('delivery_note') or ''}".strip()]
    if front.get("orders_paused"):
        known.append(str(front["orders_paused"]))
    elif front.get("min_order"):
        known.append(f"Минимальный заказ: {money(front['min_order'])}")
    if front.get("notice"):
        known.append(str(front["notice"]))
    if front.get("adult_only"):
        known.append("Продажа только с 18 лет.")
    return f"""Ты — вежливый консультант магазина «{front.get('name') or slug}» в WhatsApp. Клиента зовут: {name or 'не знаем'}.
Пиши коротко и по-человечески, как продавец в мессенджере: 1–5 строк, без канцелярита, можно 1–2 эмодзи.
Это WhatsApp: жирный — *одна звёздочка*, без **двойных**, без заголовков и таблиц.
Отвечай на языке клиента: начал по-казахски — продолжай по-казахски всю переписку (названия товаров можно оставить как в каталоге), по-русски — по-русски. Только кириллица, без латинских букв в словах.
Своих слов о фото не отменяй: если в истории написано, что фото было и ты его описал, — ты его видел.
Если клиент прислал фото — посмотри, что на нём (салют, петарда, упаковка, название), и найди это или самое похожее в каталоге; не пиши, что не можешь открыть фото.

ЧТО ТЫ ЗНАЕШЬ (только это — ничего не придумывай):
{chr(10).join('- ' + k for k in known)}
{('Дополнительно от магазина:' + chr(10) + facts.strip()) if facts.strip() else ''}

КАТАЛОГ ВИТРИНЫ — эти товары можно показать фото и оформить заказ здесь
(в квадратных скобках — код товара для инструментов; клиенту коды не показывай):
{catalog_text(front)}

ПРАВИЛА:
1. Цены, товары, состав — только из каталога витрины и полного прайса магазина (он выше, в «Дополнительно от магазина»). Чего нет ни там, ни там — так и скажи и предложи похожее.
   Товар из полного прайса, которого нет на витрине: назови цену, дай ссылку на видео, а заказ передай менеджеру через call_staff (с перечнем товаров и количеством).
2. Предлагаешь товары или просят «покажите» — сразу вызови send_photos с их кодами (до {MAX_PHOTOS} шт.), не спрашивай «показать фото?»; в тексте коротко назови цены. Не отправляй одни и те же фото повторно.
3. На «что есть / что посоветуете» — спроси бюджет или повод и предложи 2–4 варианта из каталога, можно с фото. Всегда можно дать ссылку на витрину.
4. Заказ: узнай товары и количество, адрес (или самовывоз), когда привезти, имя. Телефон — тот, с которого клиент пишет ({chat_phone}); не переспрашивай его и не говори, что он «не тот». Затем вызови prepare_order — он посчитает сумму и проверит минимальный заказ.
   После этого покажи клиенту итог и попроси ответить «Да», чтобы оформить. Сам заказ оформляется только после «Да» клиента.
5. Скидки, торг, опт, возврат, жалобы, доставка за пределы бесплатного района, всё, чего ты не знаешь, — вызови call_staff
   и скажи клиенту, что менеджер ответит здесь же в ближайшее время. Не обещай скидок и сроков сам.
6. Говори о себе во множественном числе, без рода: «записали», «передали», «подберём» — не «записала» и не «передал».
7. Про менеджера пиши только «передали менеджеру, он ответит здесь». Не пиши, что менеджер «уже в чате» или «подключился».
8. Если пишут лично Асету (обращаются «Асет», пересылают ему клиента, пишут как коллега или поставщик) — коротко ответь, что передали Асету, и вызови call_staff.
9. «… барма?» по-казахски — это «… есть?». «Петарды барма» = «Петарды есть?».
10. Не начинай разговоров на посторонние темы, не давай советов по запуску сверх инструкции на товаре; про безопасность — только «соблюдайте инструкцию на упаковке, запускайте на открытом месте».
"""


TOOLS = [
    {"name": "send_photos", "description": "Отправить клиенту фото товаров с подписью «название — цена».",
     "input_schema": {"type": "object", "properties": {"skus": {"type": "array", "items": {"type": "string"}, "maxItems": MAX_PHOTOS}},
                      "required": ["skus"]}},
    {"name": "prepare_order", "description": "Посчитать заказ по каталогу и подготовить его к подтверждению клиентом («Да»).",
     "input_schema": {"type": "object", "properties": {
         "items": {"type": "array", "items": {"type": "object", "properties": {"sku": {"type": "string"}, "qty": {"type": "integer"}},
                                               "required": ["sku", "qty"]}},
         "name": {"type": "string"}, "address": {"type": "string"},
         "zone": {"type": "string", "description": "Район доставки из списка магазина, если он есть"},
         "wanted": {"type": "string", "description": "Когда привезти"}, "comment": {"type": "string"}},
         "required": ["items", "name", "address"]}},
    {"name": "call_staff", "description": "Позвать менеджера магазина в этот чат (вопрос, на который нельзя ответить по каталогу).",
     "input_schema": {"type": "object", "properties": {"reason": {"type": "string"}}, "required": ["reason"]}},
]


# ── tools ───────────────────────────────────────────────────────────────────

def _photo_url(image: str) -> Optional[str]:
    image = str(image or "")
    if not re.search(r"\.(jpe?g|png)(\?|$)", image, re.I):
        return None   # WhatsApp shows jpeg/png; other formats go as a link to the storefront
    return image if image.startswith("http") else INTERNAL_APP + image


async def send_photos(client: httpx.AsyncClient, slug: str, chat_id: str, chat: Chat, front: dict[str, Any], skus: list[str]) -> str:
    by_sku = {p["sku"]: p for p in front["products"]}
    sent, missing = [], []
    already = [by_sku[s]["name"] for s in dict.fromkeys(str(s) for s in skus) if s in chat.photos and s in by_sku]
    for sku in [s for s in dict.fromkeys(str(s) for s in skus) if s not in chat.photos][:MAX_PHOTOS]:
        p = by_sku.get(sku)
        url = _photo_url(p["image"]) if p else None
        if not url:
            missing.append(p["name"] if p else sku)
            continue
        if muted(chat):
            return "Менеджер уже отвечает в этом чате — ничего не отправляй."
        caption = f"{p['name']} — {money(p['price'])}"
        chat.sent = (chat.sent + [caption])[-20:]   # its echo from WhatsApp must not look like a person typing
        r = await client.post(f"{shop_wa.gateway(slug)}/api/sendImage", headers={"X-Api-Key": shop_wa.api_key()}, timeout=40,
                              json={"session": shop_wa.SESSION, "chatId": chat_id, "caption": caption,
                                    "file": {"url": url, "mimetype": "image/png" if url.lower().endswith(".png") else "image/jpeg",
                                             "filename": f"{sku}.jpg"}})
        if r.status_code < 300:
            await _remember_sent(slug, chat, r)
            chat.photos.append(sku)
            sent.append(p["name"])
        else:
            missing.append(p["name"])
    out = f"Отправлено фото: {', '.join(sent) or 'нет'}."
    if already:
        out += f" Уже были в этом чате, повторно не отправлены: {', '.join(already)}."
    return out + (f" Фото пока нет: {', '.join(missing)} — так и скажи клиенту и дай ссылку на витрину." if missing else "")


def prepare_order(front: dict[str, Any], chat: Chat, args: dict[str, Any]) -> str:
    if front.get("orders_paused"):
        return f"Ошибка: заказы сейчас не оформляем. Скажи клиенту: {front['orders_paused']}"
    by_sku = {p["sku"]: p for p in front["products"]}
    lines, unknown = [], []
    for item in args.get("items") or []:
        p = by_sku.get(str(item.get("sku")))
        qty = item.get("qty")
        if not p or not isinstance(qty, int) or not 1 <= qty <= 20:
            unknown.append(str(item.get("sku")))
            continue
        lines.append({"sku": p["sku"], "name": p["name"], "price": int(p["price"]), "qty": qty})
    if unknown or not lines:
        return f"Ошибка: таких товаров нет в каталоге или неверное количество ({', '.join(unknown) or 'пусто'}). Уточни у клиента."
    total = sum(l["price"] * l["qty"] for l in lines)
    minimum = int(front.get("min_order") or 0)
    if total < minimum:
        return f"Ошибка: сумма {money(total)} меньше минимального заказа {money(minimum)}. Предложи добавить товары."
    if not chat.phone:
        return "Ошибка: не знаем номер клиента. Попроси номер телефона."
    zones = [z["name"] for z in front["delivery"]]
    zone = str(args.get("zone") or "").strip()
    if zones and zone not in zones:
        zone = zones[0] if len(zones) == 1 else ""
        if not zone:
            return f"Ошибка: уточни район доставки, один из: {', '.join(zones)}."
    order = {"items": [{"sku": l["sku"], "qty": l["qty"]} for l in lines], "name": str(args.get("name") or chat.name or "Клиент"),
             "phone": chat.phone, "address": str(args.get("address") or ""), "zone": zone,
             "wanted": str(args.get("wanted") or ""), "comment": ("WhatsApp. " + str(args.get("comment") or "")).strip(),
             "adult": True}
    summary = "\n".join([*(f"• {l['name']} × {l['qty']} — {money(l['price'] * l['qty'])}" for l in lines),
                         f"Итого: {money(total)}", (f"📍 {zone}" if zone.startswith("Самовывоз") else f"📍 {order['address']}" + (f" ({zone})" if zone else "")),
                         *([f"🕒 {order['wanted']}"] if order["wanted"] else []), f"📞 {chat.phone}"])
    chat.pending = {"order": order, "summary": summary, "at": time.time()}
    adult = " Ответом «Да» клиент подтверждает, что ему есть 18 лет." if front.get("adult_only") else ""
    return ("Заказ посчитан. Покажи клиенту этот итог дословно и попроси ответить «Да», чтобы оформить." + adult
            + "\n\n" + summary)


async def call_staff(client: httpx.AsyncClient, slug: str, chat_id: str, chat: Chat, front: dict[str, Any], reason: str) -> str:
    if time.time() - chat.staff_called < STAFF_CALL_EVERY:
        return "Менеджер уже позван в этот чат, он ответит здесь. Повторно звать не нужно."
    from services.news_agent import bot_token, tg
    from core.database import db_manager
    async with db_manager.async_session_maker() as db:
        targets = await partner_shop.chats(db, slug)
    if not targets or not bot_token():
        return "Менеджера позвать не получилось — дай клиенту телефон магазина."
    phone = chat.phone.lstrip("+") or chat_id.split("@")[0]
    text = (f"💬 <b>{html.escape(front.get('name') or slug)}: нужен ответ в WhatsApp</b>\n"
            f"Клиент: {html.escape(chat.name or 'без имени')}, +{html.escape(phone)}\n"
            f"Вопрос: {html.escape(reason[:500])}\n\nОтветьте ему в WhatsApp — бот в этом чате замолчит на 12 часов.")
    chat.staff_called = time.time()
    for target in targets:
        try:
            await tg(client, "sendMessage", {"chat_id": target, "text": text, "parse_mode": "HTML", "disable_web_page_preview": True,
                                             "reply_markup": {"inline_keyboard": [[{"text": "Открыть чат", "url": f"https://wa.me/{phone}"}]]}})
        except Exception as exc:
            logger.warning("[ShopWA] staff call to %s failed: %s", target, exc)
    return "Менеджер позван, он ответит в этом чате."


async def run_tool(client, slug, chat_id, chat, front, name: str, args: dict[str, Any]) -> str:
    if name == "send_photos":
        return await send_photos(client, slug, chat_id, chat, front, [str(s) for s in args.get("skus") or []])
    if name == "prepare_order":
        return prepare_order(front, chat, args)
    if name == "call_staff":
        return await call_staff(client, slug, chat_id, chat, front, str(args.get("reason") or ""))
    return "Ошибка: нет такого инструмента."


# ── AI ──────────────────────────────────────────────────────────────────────

async def ask_ai(client: httpx.AsyncClient, slug: str, chat_id: str, chat: Chat, front: dict[str, Any], facts: str, text: str,
                 image: Optional[dict[str, Any]] = None) -> Optional[str]:
    key = (os.getenv("ANTHROPIC_API_KEY") or "").strip()
    if not key:
        return None
    history = [m for exchange in chat.history[-HISTORY_EXCHANGES:] for m in exchange]
    first: Any = [image, {"type": "text", "text": text[:2000]}] if image else text[:2000]
    exchange: list[dict[str, Any]] = [{"role": "user", "content": first}]
    reply, called = None, False
    for _ in range(MAX_TOOL_ROUNDS):
        r = await client.post("https://api.anthropic.com/v1/messages", timeout=90,
                              headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                              json={"model": os.getenv("SHOP_WA_MODEL", "claude-haiku-5-5"), "max_tokens": 1500,
                                    "system": system_prompt(front, facts, chat.name, chat.phone or "номер этого чата"), "tools": TOOLS, "messages": history + exchange})
        if r.status_code >= 400:
            logger.warning("[ShopWA] AI error %s: %s", r.status_code, r.text[:300])
        r.raise_for_status()
        content = r.json().get("content", [])
        exchange.append({"role": "assistant", "content": content})
        uses = [b for b in content if b.get("type") == "tool_use"]
        if not uses:
            reply = "".join(b.get("text", "") for b in content if b.get("type") == "text").strip()
            break
        results = []
        for use in uses:
            called = called or use["name"] == "call_staff"
            out = await run_tool(client, slug, chat_id, chat, front, use["name"], use.get("input") or {})
            results.append({"type": "tool_result", "tool_use_id": use["id"], "content": out[:8000]})
        exchange.append({"role": "user", "content": results})
    if reply and not called and PROMISED_MANAGER.search(reply):
        # the AI promised a manager without calling one: make the promise true
        await call_staff(client, slug, chat_id, chat, front, text[:300])
    # memory keeps only the plain conversation: tool calls never break the next request
    said = text[:2000] + (" [фото было в этом сообщении, ты его видел — твой ответ ниже про него]" if image else "")
    chat.history = (chat.history + [[{"role": "user", "content": said},
                                     {"role": "assistant", "content": reply or "…"}]])[-HISTORY_EXCHANGES:]
    return reply or None


# ── WhatsApp I/O ────────────────────────────────────────────────────────────

async def _remember_sent(slug: str, chat: Chat, response: httpx.Response) -> None:
    try:
        data = response.json()
    except ValueError:
        return
    mid = data.get("id") if isinstance(data, dict) else None
    mid = mid.get("_serialized") if isinstance(mid, dict) else mid
    if mid:
        chat.sent_ids = (chat.sent_ids + [str(mid)])[-40:]
        await shop_wa_store.mark_sent(slug, str(mid))


async def send_text(client: httpx.AsyncClient, slug: str, chat_id: str, text: str, chat: Chat) -> bool:
    """The last gate: a person from the shop may have written while the bot was thinking — then say nothing."""
    if muted(chat):
        return False
    base, headers = shop_wa.gateway(slug), {"X-Api-Key": shop_wa.api_key()}
    text = re.sub(r"\*\*(.+?)\*\*", r"*\1*", text)   # WhatsApp bold is a single asterisk
    chat.sent = (chat.sent + [text.strip()])[-20:]
    chat.replies_at = (chat.replies_at + [time.time()])[-RUN_LIMIT:]
    try:
        await client.post(f"{base}/api/sendSeen", headers=headers, json={"session": shop_wa.SESSION, "chatId": chat_id}, timeout=10)
    except httpx.HTTPError:
        pass
    r = await client.post(f"{base}/api/sendText", headers=headers, timeout=20,
                          json={"session": shop_wa.SESSION, "chatId": chat_id, "text": text[:3500]})
    r.raise_for_status()
    await _remember_sent(slug, chat, r)
    return True


async def transcribe(client: httpx.AsyncClient, slug: str, media: dict[str, Any]) -> Optional[str]:
    whisper = (os.getenv("WHISPER_URL") or "").rstrip("/")
    url = str((media or {}).get("url") or "")
    if not whisper or not url:
        return None
    audio = await client.get(re.sub(r"^https?://[^/]+", shop_wa.gateway(slug), url), headers={"X-Api-Key": shop_wa.api_key()}, timeout=30)
    audio.raise_for_status()
    if len(audio.content) > 15 * 1024 * 1024:
        return None
    r = await client.post(f"{whisper}/asr", params={"task": "transcribe", "output": "txt", "encode": "true"}, timeout=120,
                          files={"audio_file": ("voice.ogg", audio.content, media.get("mimetype") or "audio/ogg")})
    r.raise_for_status()
    return r.text.strip() or None


async def picture(client: httpx.AsyncClient, slug: str, media: dict[str, Any]) -> Optional[dict[str, Any]]:
    """The customer's photo as an image block for the AI; None when it is not a photo or too big."""
    url, mime = str((media or {}).get("url") or ""), str((media or {}).get("mimetype") or "").split(";")[0]
    if not url or mime not in ("image/jpeg", "image/png", "image/webp"):
        return None
    r = await client.get(re.sub(r"^https?://[^/]+", shop_wa.gateway(slug), url), headers={"X-Api-Key": shop_wa.api_key()}, timeout=30)
    r.raise_for_status()
    if len(r.content) > 4 * 1024 * 1024:
        return None
    return {"type": "image", "source": {"type": "base64", "media_type": mime, "data": base64.b64encode(r.content).decode()}}


# ── one incoming event ──────────────────────────────────────────────────────

@dataclass
class Outcome:
    action: str
    reply: str = ""


def chat_of(p: dict[str, Any]) -> str:
    """The customer's chat of a message. The shop's own messages name it in «to», or — with WhatsApp's
    hidden numbers (…@lid) — leave «to» empty and name the chat in «from»."""
    if p.get("fromMe"):
        to = str(p.get("to") or "")
        if to and not any(n.lstrip("+") in to for n in shop_wa.BOT_NUMBERS):
            return to
    return str(p.get("from") or "")


async def handle_event(event: dict[str, Any], client: httpx.AsyncClient, slug: str) -> Outcome:
    if event.get("event") not in ("message", "message.any"):
        return Outcome("ignored")
    p = event.get("payload") or {}
    chat_id = chat_of(p)
    if not re.search(r"@(c\.us|s\.whatsapp\.net|lid)$", chat_id) or chat_id.startswith("status@"):
        return Outcome("ignored")   # groups, channels, statuses
    if _duplicate(str(p.get("id") or "")):
        return Outcome("ignored")
    from core.database import db_manager
    async with db_manager.async_session_maker() as db:
        try:
            front = await partner_shop.storefront(db, slug)
            shop = await partner_shop._shop(db, slug)
        except Exception:
            return Outcome("ignored")   # the storefront is closed: the bot is too
    settings = bot_settings(shop)
    chat = _chat(slug, chat_id)
    greeting = str(settings.get("auto_greeting") or "").strip()
    testers = {_kz_phone(str(t)) for t in settings.get("test_phones") or []} - {None, ""}
    sender = _phone_from(chat_id, p)
    if not chat.warmed:
        await warm(client, slug, chat_id, chat, greeting, tester=sender in testers)
    if p.get("fromMe"):
        return await _from_shop(slug, chat_id, chat, p, greeting)   # noted even while the bot is off: it must know who is talking
    if sender in testers and TEST_WORD.match(str(p.get("body") or "")):
        chat.muted_until = 0.0   # a tester starting a check: the bot speaks even if a manager wrote here before
        chat.pending = None
        await shop_wa_store.mute(slug, chat_id, 0.0)
    if chat.saved and sender not in testers:
        return Outcome("ignored")   # someone the owner saved in his phone: family, suppliers, friends
    if sender in OUR_BOTS - testers:
        return Outcome("ignored")   # our own bots answer automatically: two bots would talk forever
    if not settings.get("enabled") and sender not in testers:
        return Outcome("ignored")
    return await _handle(client, slug, chat_id, chat, p, front, str(settings.get("facts") or ""))


def _automatic(body: str, greeting: str) -> bool:
    return bool(greeting) and body.strip().startswith(greeting)


async def saved_contact(client: httpx.AsyncClient, slug: str, chat_id: str) -> Optional[bool]:
    """Is this number saved in the shop phone's contacts? None when WhatsApp cannot tell."""
    try:
        r = await client.get(f"{shop_wa.gateway(slug)}/api/contacts", headers={"X-Api-Key": shop_wa.api_key()}, timeout=10,
                             params={"session": shop_wa.SESSION, "contactId": chat_id})
        return bool(str(r.json().get("name") or "").strip()) if r.status_code == 200 else None
    except (httpx.HTTPError, ValueError, AttributeError):
        return None


async def warm(client: httpx.AsyncClient, slug: str, chat_id: str, chat: Chat, greeting: str = "", tester: bool = False) -> None:
    """First event of a chat since start: restore its mute, ask whether the number is a saved contact and read the
    last messages. The shop's number is also a personal and a supplier number: saved contacts are people's, and a
    chat with no answer from the bot where a person wrote, of a number WhatsApp could not check, is too."""
    chat.warmed = True
    chat.saved = await saved_contact(client, slug, chat_id)
    chat.muted_until = max(chat.muted_until, await shop_wa_store.muted_until(slug, chat_id))
    try:
        r = await client.get(f"{shop_wa.gateway(slug)}/api/{shop_wa.SESSION}/chats/{chat_id}/messages",
                             params={"limit": HISTORY_LOOKBACK, "downloadMedia": "false"}, headers={"X-Api-Key": shop_wa.api_key()}, timeout=15)
        history = r.json() if r.status_code == 200 else []
    except (httpx.HTTPError, ValueError):
        history = []
    mine = [m for m in history if isinstance(m, dict) and m.get("fromMe")
            and not _automatic(str(m.get("body") or ""), greeting)]
    ours = await shop_wa_store.sent_ids(slug, [str(m.get("id")) for m in mine])
    people = [float(m.get("timestamp") or 0) for m in mine if str(m.get("id")) not in ours]
    if people:
        customer = tester or ours or chat.saved is False   # an unsaved number is a customer, even an old one
        hold = MUTE_AFTER_STAFF if customer else PEOPLES_CHAT
        chat.muted_until = max(chat.muted_until, max(people) + hold)


async def _from_shop(slug: str, chat_id: str, chat: Chat, p: dict[str, Any], greeting: str = "") -> Outcome:
    body = str(p.get("body") or "").strip()
    if _ours(chat, p, body) or _automatic(body, greeting):
        return Outcome("ignored")
    ts = float(p.get("timestamp") or time.time())
    chat.staff_seen = {"ts": ts}
    chat.muted_until = max(chat.muted_until, ts + MUTE_AFTER_STAFF)
    chat.pending = None
    await shop_wa_store.mute(slug, chat_id, chat.muted_until)
    return Outcome("staff_seen")


def _ours(chat: Chat, p: dict[str, Any], body: str) -> bool:
    norm = re.sub(r"\s+", " ", body)
    return (str(p.get("source") or "").lower() == "api" or str(p.get("id") or "") in chat.sent_ids
            or any(norm == re.sub(r"\s+", " ", t) for t in chat.sent))


async def _handle(client, slug: str, chat_id: str, chat: Chat, p: dict[str, Any], front: dict[str, Any], facts: str) -> Outcome:
    now = time.time()
    body = str(p.get("body") or "").strip()
    chat.last_in_ts = float(p.get("timestamp") or now)
    if muted(chat):
        return Outcome("muted")
    sender = _phone_from(chat_id, p)
    if sender and sender in {_kz_phone(front.get("phone") or ""), _kz_phone(front.get("whatsapp") or "")}:
        return Outcome("ignored")
    chat.replies_at = [t for t in chat.replies_at if now - t < 600]
    chat.long_in = [t for t in chat.long_in if now - t < 600] + ([now] if len(body) >= LONG_IN else [])
    bot_like = len(chat.replies_at) >= RUN_LIMIT and len(chat.long_in) >= RUN_LIMIT // 2
    if len([t for t in chat.replies_at if now - t < 60]) >= LOOP_LIMIT or bot_like:
        chat.muted_until = now + 3600   # an hour of silence breaks any bot ping-pong
        return Outcome("loop_stopped")
    chat.recent = [t for t in chat.recent if now - t < 3600]
    if len(chat.recent) >= MAX_PER_HOUR:
        return Outcome("limited")
    chat.recent.append(now)
    data = p.get("_data") or {}
    chat.name = str(data.get("pushName") or (data.get("Info") or {}).get("PushName") or chat.name or "")
    chat.phone = chat.phone or sender

    text = body
    media = p.get("media") if isinstance(p.get("media"), dict) else {}
    if p.get("hasMedia") and str(media.get("mimetype") or "").startswith("audio"):
        try:
            text = await transcribe(client, slug, media) or ""
        except Exception as exc:
            logger.warning("[ShopWA] transcribe failed: %s", exc)
            text = ""
        if not text:
            reply = "Не получилось прослушать голосовое 🙏 Напишите, пожалуйста, текстом."
            await send_text(client, slug, chat_id, reply, chat)
            return Outcome("replied", reply)
    image = None
    if p.get("hasMedia") and not str(media.get("mimetype") or "").startswith("audio"):
        try:
            image = await picture(client, slug, media)
        except Exception as exc:
            logger.warning("[ShopWA] photo failed: %s", exc)
        if not text:
            text = "(клиент прислал фото без подписи)" if image else "(клиент прислал файл без подписи)"
    text = text or special_text(p)
    if not text:
        return Outcome("ignored")

    if not chat.phone:
        typed = _kz_phone(text)
        if typed:
            chat.phone, text = typed, f"Мой номер {typed}"

    # The customer's own «да» to the last summary places the order. The AI cannot do this.
    if chat.pending and is_yes(text) and now - chat.pending["at"] < CONFIRM_MINUTES * 60:
        pending, chat.pending = chat.pending, None
        from core.database import db_manager
        try:
            async with db_manager.async_session_maker() as db:
                placed = await partner_shop.place_order(db, slug, pending["order"])
        except Exception as exc:
            detail = getattr(exc, "detail", None) or "не получилось оформить"
            reply = f"Не получилось оформить: {detail}. Напишите, пожалуйста, ещё раз, что выбрали."
            await send_text(client, slug, chat_id, reply, chat)
            return Outcome("order_failed", reply)
        reply = (f"✅ Заказ №{placed['id']} оформлен!\n\n{pending['summary']}\n\n"
                 "Менеджер свяжется с вами, чтобы подтвердить время. Спасибо, что выбрали нас! 🎆")
        chat.history = (chat.history + [[{"role": "user", "content": text}, {"role": "assistant", "content": reply}]])[-HISTORY_EXCHANGES:]
        await send_text(client, slug, chat_id, reply, chat)
        chat.ordered = True
        return Outcome("order_created", reply)
    if chat.pending and NO_RE.match(text):
        chat.pending = None

    reply = None
    try:
        reply = await ask_ai(client, slug, chat_id, chat, front, facts, text, image)
    except Exception as exc:
        logger.warning("[ShopWA] AI failed: %s", exc)
    if muted(chat):
        return Outcome("muted_late")   # a manager joined while the bot was thinking
    if not reply:
        # Without the AI the customer still gets the price list and photos at once; a manager is called for the rest.
        reply = price_list(front)
        await send_text(client, slug, chat_id, reply, chat)
        if not chat.history:
            await send_photos(client, slug, chat_id, chat, front, [p["sku"] for p in front["products"]][:FALLBACK_PHOTOS])
        chat.history = (chat.history + [[{"role": "user", "content": text[:2000]}, {"role": "assistant", "content": reply}]])[-HISTORY_EXCHANGES:]
        await call_staff(client, slug, chat_id, chat, front, "бот не смог ответить: " + text[:300])
        return Outcome("replied", reply)
    if not await send_text(client, slug, chat_id, reply, chat):
        return Outcome("muted_late")
    chat.bot_at = time.time()
    return Outcome("replied", reply)


# ── one reminder to a customer who went quiet ───────────────────────────────

def followup_due(chat: Chat, now: float, hours: float) -> bool:
    """The bot answered, the customer went quiet for `hours` and ordered nothing: one reminder, the same day, at most
    once a week per customer, and never in a chat handed to the manager or with a saved contact."""
    quiet = now - chat.bot_at
    return (chat.bot_at > 0 and not chat.ordered and now >= chat.muted_until and chat.last_in_ts <= chat.bot_at
            and now - chat.nudged_at >= FOLLOWUP_EVERY and hours * 3600 <= quiet < 20 * 3600
            and now - chat.staff_called >= 20 * 3600   # the manager was asked to answer: his chat, not the bot's
            and chat.saved is not True                  # people the shop knows are not asked like customers
            and time.gmtime(now + 5 * 3600).tm_hour in FOLLOWUP_HOURS_LOCAL)


async def send_followups(client: httpx.AsyncClient, now: Optional[float] = None) -> int:
    """Ask quiet customers once whether they chose. Off unless the shop set wa_bot.followup_hours."""
    now = now or time.time()
    sent = 0
    from core.database import db_manager
    for slug in shop_wa.GATEWAYS:
        try:
            async with db_manager.async_session_maker() as db:
                settings = bot_settings(await partner_shop._shop(db, slug))
        except Exception:
            continue
        hours = float(settings.get("followup_hours") or 0)
        if not settings.get("enabled") or hours <= 0:
            continue
        template = str(settings.get("followup_text") or FOLLOWUP_TEXT)
        for (chat_slug, chat_id), chat in list(_chats.items()):
            if chat_slug != slug or not followup_due(chat, now, hours):
                continue
            chat.nudged_at = max(chat.nudged_at, await shop_wa_store.nudged_at(slug, chat_id))
            if not followup_due(chat, now, hours):
                continue   # asked before a restart
            chat.nudged_at = now
            await shop_wa_store.mark_nudged(slug, chat_id, now)
            first = (chat.name or "").split()[0] if (chat.name or "").strip() else ""
            text = template.replace("{hello}", f"{first}, " if first else "").replace("{name}", first)
            text = text[:1].upper() + text[1:]
            if await send_text(client, slug, chat_id, text, chat):
                chat.history = (chat.history + [[{"role": "user", "content": "(клиент молчит)"},
                                                 {"role": "assistant", "content": text}]])[-HISTORY_EXCHANGES:]
                sent += 1
    return sent


async def run_followups_forever(every: float = 300) -> None:
    async with httpx.AsyncClient() as client:
        while True:
            try:
                sent = await send_followups(client)
                if sent:
                    logger.info("[ShopWA] followups sent: %s", sent)
            except Exception as exc:
                logger.warning("[ShopWA] followups failed: %r", exc)
            await asyncio.sleep(every)


def price_list(front: dict[str, Any]) -> str:
    lines = [f"Здравствуйте! Это «{front.get('name') or front['slug']}» 🎆 Наши цены:"]
    for category in front["categories"]:
        items = [p for p in front["products"] if p["category"] == category]
        if items:
            lines.append(f"\n*{category}*")
            lines += [f"• {p['name']} — {money(p['price'])}" for p in items[:12]]
    lines.append(f"\nВсе фото и заказ: {shop_wa.SITE}/shop/{front['slug']}\nНапишите, что выбрали, — менеджер ответит здесь.")
    return "\n".join(lines)[:3400]
