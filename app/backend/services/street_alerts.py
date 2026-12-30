"""«Свет и вода на моей улице»: a resident names the street and hears about its cut-offs.

A card of the topic «utilities» with addresses is compared with the subscribers' streets when it is published. Nobody
is written to by itself: the owner gets the number of people in Telegram and presses the button, once per card.
"""
from __future__ import annotations

import asyncio
import html
import logging
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Optional

import httpx
from sqlalchemy import text

from services.neighbors import STREETS, canon_street, ensure_tables as ensure_neighbors

logger = logging.getLogger(__name__)
KZ = timezone(timedelta(hours=5))
TOPIC = "utilities"
CALLBACK_RE = re.compile(r"^su:(y|n):(\d+)$")
NOT_A_STREET = re.compile(r"рабоч\w*\s+(пос|дн)\w*")  # «Рабочий посёлок» is the district, not Рабочая street
_ready: set[int] = set()
_tasks: set[asyncio.Task] = set()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


async def ensure_tables(db) -> None:
    key = id(getattr(db, "bind", None))
    if key in _ready:
        return
    try:
        await _create_tables(db)
    except Exception:
        await db.rollback()  # two first requests at once: the other one created the tables
        await _create_tables(db)
    _ready.add(key)


async def _create_tables(db) -> None:
    postgres = getattr(getattr(getattr(db, "bind", None), "dialect", None), "name", "") == "postgresql"
    pk = "SERIAL PRIMARY KEY" if postgres else "INTEGER PRIMARY KEY AUTOINCREMENT"
    for stmt in (
        "CREATE TABLE IF NOT EXISTS street_alerts (user_id VARCHAR(64) PRIMARY KEY, street VARCHAR(80) NOT NULL, created_at VARCHAR(32))",
        f"CREATE TABLE IF NOT EXISTS street_alert_sends (id {pk}, slug VARCHAR(80) NOT NULL, status VARCHAR(12) NOT NULL, "
        "people INTEGER DEFAULT 0, created_at VARCHAR(32), decided_at VARCHAR(32))",
        "CREATE UNIQUE INDEX IF NOT EXISTS street_alert_sends_once ON street_alert_sends (slug)",
    ):
        await db.execute(text(stmt))
    await db.commit()


# ---------------- the resident's street ----------------
async def street_of(db, user_id: str) -> Optional[str]:
    await ensure_tables(db)
    return (await db.execute(text("SELECT street FROM street_alerts WHERE user_id = :u"), {"u": user_id})).scalar()


async def suggested_street(db, user_id: str) -> Optional[str]:
    """The street the resident has already given in «Мой дом»."""
    await ensure_neighbors(db)
    return (await db.execute(text("SELECT street FROM nb_members WHERE user_id = :u"), {"u": user_id})).scalar()


async def subscribe(db, user_id: str, raw: str) -> str:
    street, _ = canon_street(raw)
    await ensure_tables(db)
    await db.execute(text("INSERT INTO street_alerts (user_id, street, created_at) VALUES (:u, :s, :t) "
                          "ON CONFLICT (user_id) DO UPDATE SET street = :s"), {"u": user_id, "s": street, "t": now_iso()})
    await db.commit()
    return street


async def unsubscribe(db, user_id: str) -> None:
    await ensure_tables(db)
    await db.execute(text("DELETE FROM street_alerts WHERE user_id = :u"), {"u": user_id})
    await db.commit()


# ---------------- a card and its streets ----------------
def _plain(value: str) -> str:
    return value.lower().replace("ё", "е")


def on_street(street: str, addresses: str) -> bool:
    """Is the street named in the addresses? A street from the list is found by its known spellings, any other by its stem."""
    keys = STREETS.get(street) or (_plain(street)[:-2] if len(street) > 5 else _plain(street),)
    where = NOT_A_STREET.sub(" ", _plain(addresses))
    return any(re.search(rf"(?<!\w){re.escape(_plain(k))}", where) for k in keys)


def is_current(card: dict, today: Optional[date] = None) -> bool:
    until = card.get("valid_until") or card.get("valid_from")
    return not card.get("cancelled_note") and (not until or date.fromisoformat(until) >= (today or datetime.now(KZ).date()))


async def readers(db, card: dict) -> list[tuple[str, str]]:
    """(user, street) of everybody whose street is in the card."""
    await ensure_tables(db)
    addresses = card.get("addresses") or ""
    rows = (await db.execute(text("SELECT user_id, street FROM street_alerts"))).all()
    named = {street: on_street(street, addresses) for street in {r.street for r in rows}}
    return [(r.user_id, r.street) for r in rows if named[r.street]]


# ---------------- the owner decides ----------------
async def propose(db, card: dict) -> int:
    """Asks the owner once whether to tell the residents of the streets in this card. Returns the number of people."""
    if card.get("topic") != TOPIC or not card.get("published") or not card.get("addresses") or not is_current(card):
        return 0
    people = await readers(db, card)
    if not people:
        return 0
    created = await db.execute(text("INSERT INTO street_alert_sends (slug, status, people, created_at) VALUES (:s, 'asked', :n, :t) "
                                    "ON CONFLICT (slug) DO NOTHING RETURNING id"), {"s": card["slug"], "n": len(people), "t": now_iso()})
    send_id = created.scalar()
    await db.commit()
    if send_id is None:
        return 0
    try:
        await _ask_owner(int(send_id), card, people)
    except Exception as exc:
        logger.warning("[StreetAlerts] the owner was not asked: %s", exc)
        await db.execute(text("DELETE FROM street_alert_sends WHERE id = :i"), {"i": send_id})  # the next save asks again
        await db.commit()
        return 0
    return len(people)


async def _ask_owner(send_id: int, card: dict, people: list[tuple[str, str]]) -> None:
    from services.news_agent import owner_send
    streets = ", ".join(sorted({street for _, street in people}))
    message = (f"⚡ <b>Предупредить жителей?</b>\n\n{html.escape(card['title'])}\n\nУлицы: {html.escape(streets)}\n"
               f"Получат: {len(people)} чел.\n\nТекст: «{html.escape(notice(card, people[0][1])[1])}»")
    markup = {"inline_keyboard": [[{"text": f"✅ Отправить ({len(people)})", "callback_data": f"su:y:{send_id}"},
                                   {"text": "Не отправлять", "callback_data": f"su:n:{send_id}"}]]}
    async with httpx.AsyncClient(timeout=20) as client:
        await owner_send(client, "news", "sendMessage", {"text": message[:3500], "parse_mode": "HTML", "reply_markup": markup})


async def handle_callback(db, client: httpx.AsyncClient, data: str, chat_id: Any, message: dict) -> Optional[str]:
    from services.news_agent import tg
    match = CALLBACK_RE.match(data or "")
    if not match:
        return None
    answer = await decide(db, int(match.group(2)), match.group(1) == "y")
    try:
        await tg(client, "editMessageReplyMarkup", {"chat_id": chat_id, "message_id": message.get("message_id"),
                                                    "reply_markup": {"inline_keyboard": [[{"text": f"• {answer}", "callback_data": "su:x"}]]}})
    except Exception as exc:
        logger.info("[StreetAlerts] could not update buttons: %s", exc)
    return answer


async def decide(db, send_id: int, approve: bool) -> str:
    from services import useful
    await ensure_tables(db)
    slug = (await db.execute(text("SELECT slug FROM street_alert_sends WHERE id = :i"), {"i": send_id})).scalar()
    card = await useful.get(db, slug) if slug else None
    if approve and not (card and is_current(card)):
        return "Новость уже неактуальна"
    people = await readers(db, card) if approve else []
    claimed = await db.execute(text("UPDATE street_alert_sends SET status = :s, people = :n, decided_at = :t WHERE id = :i AND status = 'asked'"),
                               {"s": "sent" if approve else "skipped", "n": len(people), "t": now_iso(), "i": send_id})
    await db.commit()
    if not claimed.rowcount:
        return "Уже решено"
    if not approve:
        return "Не отправлено"
    task = asyncio.create_task(_deliver(card, people))  # Telegram does not wait for the phones
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return f"Отправляем: {len(people)} чел."


def notice(card: dict, street: str) -> tuple[str, str]:
    return card["title"][:120], f"В списке есть улица {street}. Проверьте свой дом."


async def _deliver(card: dict, people: list[tuple[str, str]]) -> None:
    from core.database import db_manager
    from services.user_notifications import send_user_notification
    if not db_manager.async_session_maker:
        return
    async with db_manager.async_session_maker() as db:
        for user_id, street in people:
            title, body = notice(card, street)
            try:
                await send_user_notification(db, user_id=user_id, category="SYSTEM", event_key=f"street:{card['slug']}", title=title,
                                             body=body, path=f"/useful/{card['slug']}", entity_type="street_alert", entity_id=card["slug"])
                await db.commit()
            except Exception as exc:
                await db.rollback()
                logger.warning("[StreetAlerts] one notice failed: %s", exc)
