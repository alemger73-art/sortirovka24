"""Баня в Сортировка 24: free hours, booking with a Kaspi prepayment, and the bathhouse's own books.

A day is a grid of 30-minute steps between opening and closing (closing may run past midnight). Every session
blocks its own time plus 30 minutes for cleaning after it. A new booking holds its hours while it waits for the
prepayment; the owner confirms the money in Telegram, otherwise the hold lapses by itself. Bonuses (the Дам Алем
wallet) may pay up to 15% of a session; a cancelled booking gives them back. The owner keeps the books in Telegram:
prepayments, the rest paid on the spot, sales (веники) and expenses (дрова, вода, свет), with a day and a month report.
"""
from __future__ import annotations

import html
import json
import logging
import math
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Optional
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import text

logger = logging.getLogger(__name__)
KZ = ZoneInfo("Asia/Almaty")
STEP = 30
TOPIC_BOOKINGS = "paid"
TOPIC_REPORTS = "reports"

DEFAULTS: dict[str, Any] = {
    "enabled": False,
    "title": "Баня «Рабочий посёлок»",
    "address": "Рабочий посёлок, Караганда",
    "open": "10:00", "close": "00:00",      # close earlier than open means after midnight
    "price_hour": 4000, "people_included": 4, "extra_person_hour": 500, "people_max": 6,
    "min_hours": 1.0, "max_hours": 6.0, "cleaning_min": 30,
    "prepay_percent": 50, "hold_min": 30, "bonus_percent": 15, "free_cancel_hours": 3,
    "kaspi_phone": "8 700 345 28 54", "kaspi_name": "Асия К.",
    "phone": "+7 700 295 50 45",
    "included": ["Парилка", "Душ", "Комната отдыха с кухней", "Чай и самовар"],
    "testers": ["7002955045"],
    "last_report": "",
}
STATUS_RU = {"pending": "ждёт предоплату", "confirmed": "подтверждена", "done": "завершена",
             "cancelled": "отменена", "expired": "не оплачена вовремя", "no_show": "не пришли"}
HOLDING = ("pending", "confirmed")
_ready: set[int] = set()


class BanyaError(ValueError):
    """A request that cannot be done; the message is shown to the resident as is."""


def now() -> datetime:
    return datetime.now(KZ)


def now_iso() -> str:
    return now().isoformat(timespec="seconds")


def hm(value: str) -> int:
    h, m = (int(x) for x in value.split(":"))
    return h * 60 + m


def clock(minutes: int) -> str:
    return f"{(minutes // 60) % 24:02d}:{minutes % 60:02d}"


def money(value: int) -> str:
    return f"{value:,}".replace(",", " ") + " ₸"


# ---------------- tables and settings ----------------
async def ensure_tables(db) -> None:
    key = id(getattr(db, "bind", None))
    if key in _ready:
        return
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    pk = "SERIAL PRIMARY KEY" if getattr(dialect, "name", "") == "postgresql" else "INTEGER PRIMARY KEY AUTOINCREMENT"
    try:
        for ddl in (
            "CREATE TABLE IF NOT EXISTS banya_settings (id INTEGER PRIMARY KEY, data TEXT NOT NULL)",
            f"CREATE TABLE IF NOT EXISTS banya_bookings (id {pk}, user_id VARCHAR(64), name VARCHAR(80), phone VARCHAR(32), "
            "day VARCHAR(10) NOT NULL, start_min INTEGER NOT NULL, end_min INTEGER NOT NULL, people INTEGER NOT NULL, "
            "total INTEGER NOT NULL, bonus INTEGER NOT NULL DEFAULT 0, to_pay INTEGER NOT NULL, prepay INTEGER NOT NULL, "
            "status VARCHAR(16) NOT NULL, source VARCHAR(16) NOT NULL DEFAULT 'site', note TEXT, paid_rest VARCHAR(8), "
            "created_at VARCHAR(32), updated_at VARCHAR(32))",
            f"CREATE TABLE IF NOT EXISTS banya_blocks (id {pk}, day VARCHAR(10) NOT NULL, start_min INTEGER NOT NULL, "
            "end_min INTEGER NOT NULL, reason VARCHAR(120), created_at VARCHAR(32))",
            f"CREATE TABLE IF NOT EXISTS banya_cash (id {pk}, day VARCHAR(10) NOT NULL, kind VARCHAR(8) NOT NULL, "
            "category VARCHAR(40) NOT NULL, amount INTEGER NOT NULL, method VARCHAR(8), booking_id INTEGER, note VARCHAR(160), "
            "created_at VARCHAR(32))",
            "CREATE INDEX IF NOT EXISTS ix_banya_bookings_day ON banya_bookings (day)",
            "CREATE INDEX IF NOT EXISTS ix_banya_cash_day ON banya_cash (day)",
        ):
            await db.execute(text(ddl))
        await db.commit()
    except Exception:
        await db.rollback()
    _ready.add(key)


def clean_settings(raw: dict) -> dict:
    out = json.loads(json.dumps(DEFAULTS))
    for key in ("enabled",):
        if key in raw:
            out[key] = bool(raw[key])
    for key in ("title", "address", "kaspi_phone", "kaspi_name", "phone", "last_report"):
        if isinstance(raw.get(key), str):
            out[key] = raw[key].strip()[:120]
    for key in ("open", "close"):
        if isinstance(raw.get(key), str) and re.fullmatch(r"([01]\d|2[0-3]):[03]0", raw[key]):
            out[key] = raw[key]
    for key, low, high in (("price_hour", 500, 100000), ("people_included", 1, 30), ("extra_person_hour", 0, 20000),
                           ("people_max", 1, 30), ("cleaning_min", 0, 120), ("prepay_percent", 0, 100),
                           ("hold_min", 5, 240), ("bonus_percent", 0, 100), ("free_cancel_hours", 0, 72)):
        if isinstance(raw.get(key), (int, float)) and low <= raw[key] <= high:
            out[key] = int(raw[key])
    for key in ("min_hours", "max_hours"):
        if isinstance(raw.get(key), (int, float)) and 0.5 <= raw[key] <= 24:
            out[key] = float(raw[key])
    if isinstance(raw.get("included"), list):
        out["included"] = [str(x)[:40] for x in raw["included"][:10]]
    if isinstance(raw.get("testers"), list):
        out["testers"] = [d for d in (re.sub(r"\D", "", str(t))[-10:] for t in raw["testers"][:20]) if len(d) == 10]
    return out


async def get_settings(db) -> dict:
    await ensure_tables(db)
    row = (await db.execute(text("SELECT data FROM banya_settings WHERE id = 1"))).first()
    return clean_settings(json.loads(row[0]) if row else {})


async def save_settings(db, updates: dict) -> dict:
    merged = clean_settings({**(await get_settings(db)), **(updates or {})})
    data = json.dumps(merged, ensure_ascii=False)
    if not (await db.execute(text("UPDATE banya_settings SET data = :d WHERE id = 1"), {"d": data})).rowcount:
        await db.execute(text("INSERT INTO banya_settings (id, data) VALUES (1, :d)"), {"d": data})
    await db.commit()
    return merged


def is_tester(user, settings: dict) -> bool:
    phone = re.sub(r"\D", "", str(getattr(user, "phone", "") or ""))[-10:]
    return bool(user) and len(phone) == 10 and phone in settings["testers"]


# ---------------- the day grid ----------------
def hours_of(settings: dict) -> tuple[int, int]:
    """Opening and closing in minutes from the day's midnight; closing past midnight is > 1440."""
    opening, closing = hm(settings["open"]), hm(settings["close"])
    return opening, closing + (1440 if closing <= opening else 0)


def price(settings: dict, people: int, minutes: int) -> int:
    hours = minutes / 60
    extra = max(0, people - settings["people_included"]) * settings["extra_person_hour"]
    return int(round((settings["price_hour"] + extra) * hours))


def bonus_cap(settings: dict, total: int) -> int:
    return int(math.floor(total * settings["bonus_percent"] / 100))


def prepay_of(settings: dict, to_pay: int) -> int:
    return int(math.ceil(to_pay * settings["prepay_percent"] / 100 / 100) * 100) if to_pay else 0


async def expire_holds(db) -> list[int]:
    """Unpaid holds past their time are released; their bonuses come back."""
    settings = await get_settings(db)
    border = (now() - timedelta(minutes=settings["hold_min"])).isoformat(timespec="seconds")
    rows = (await db.execute(text("SELECT * FROM banya_bookings WHERE status = 'pending' AND source = 'site' AND created_at < :b"),
                             {"b": border})).all()
    for row in rows:
        await _close(db, row, "expired")
    return [r.id for r in rows]


async def busy(db, day: str, settings: dict, skip: Optional[int] = None) -> list[tuple[int, int, str]]:
    """Taken stretches of a day (and the night tail of the day before) as (start, end, why) in this day's minutes."""
    previous = (date.fromisoformat(day) - timedelta(days=1)).isoformat()
    out = []
    rows = (await db.execute(text("SELECT id, day, start_min, end_min FROM banya_bookings WHERE day IN (:d, :p) AND status IN ('pending', 'confirmed')"),
                             {"d": day, "p": previous})).all()
    for r in rows:
        if r.id == skip:
            continue
        shift = -1440 if r.day == previous else 0
        out.append((r.start_min + shift, r.end_min + settings["cleaning_min"] + shift, "booked"))
    for r in (await db.execute(text("SELECT day, start_min, end_min FROM banya_blocks WHERE day IN (:d, :p)"), {"d": day, "p": previous})).all():
        shift = -1440 if r.day == previous else 0
        out.append((r.start_min + shift, r.end_min + shift, "closed"))
    return [(a, b, why) for a, b, why in out if b > 0]


async def day_grid(db, day: str) -> dict:
    """Every 30-minute start of the day: free or not, and how long a session starting there may last."""
    settings = await get_settings(db)
    await expire_holds(db)
    opening, closing = hours_of(settings)
    taken = await busy(db, day, settings)
    moment = now()
    today = moment.date().isoformat()
    now_min = moment.hour * 60 + moment.minute if day == today else (-1 if day > today else 10 ** 6)
    slots = []
    for start in range(opening, closing, STEP):
        free_until = closing
        for a, b, _ in taken:
            if a <= start < b:
                free_until = start
                break
            if a > start:
                free_until = min(free_until, a)
        longest = free_until - start
        slots.append({"start": start, "time": clock(start), "free": longest >= settings["min_hours"] * 60 and start > now_min + 30,
                      "max_minutes": min(longest, int(settings["max_hours"] * 60))})
    return {"day": day, "open": settings["open"], "close": settings["close"], "slots": slots}


# ---------------- booking ----------------
@dataclass
class Quote:
    total: int
    bonus: int
    to_pay: int
    prepay: int


async def quote(db, settings: dict, people: int, minutes: int, bonus_wanted: int, user) -> Quote:
    total = price(settings, people, minutes)
    available = await bonus_balance(db, user) if (user and bonus_wanted) else 0
    bonus = max(0, min(int(bonus_wanted or 0), bonus_cap(settings, total), int(available)))
    return Quote(total, bonus, total - bonus, prepay_of(settings, total - bonus))


async def create_booking(db, user, *, day: str, start: int, minutes: int, people: int, bonus: int = 0,
                         name: str = "", phone: str = "", note: str = "", source: str = "site") -> dict:
    settings = await get_settings(db)
    try:
        when = date.fromisoformat(day)
    except ValueError:
        raise BanyaError("Выберите дату") from None
    if when < now().date() or when > now().date() + timedelta(days=60):
        raise BanyaError("Бронь — на ближайшие 60 дней")
    if minutes % STEP or not settings["min_hours"] * 60 <= minutes <= settings["max_hours"] * 60:
        raise BanyaError(f"Время — от {settings['min_hours']:g} до {settings['max_hours']:g} часов, шагом 30 минут")
    if not 1 <= people <= settings["people_max"]:
        raise BanyaError(f"Нас вмещает до {settings['people_max']} человек")
    grid = {s["start"]: s for s in (await day_grid(db, day))["slots"]}
    slot = grid.get(start)
    if source == "site" and (not slot or not slot["free"] or slot["max_minutes"] < minutes):
        raise BanyaError("Это время уже занято — выберите другое")
    if source != "site":
        opening, closing = hours_of(settings)
        clash = any(a < start + minutes and start < b for a, b, _ in await busy(db, day, settings))
        if clash:
            raise BanyaError("На это время уже есть бронь")
    q = await quote(db, settings, people, minutes, bonus, user)
    stamp = now_iso()
    status = "pending" if source == "site" else "confirmed"
    await db.execute(text(
        "INSERT INTO banya_bookings (user_id, name, phone, day, start_min, end_min, people, total, bonus, to_pay, prepay, status, source, note, created_at, updated_at) "
        "VALUES (:u, :n, :ph, :d, :s, :e, :p, :t, :b, :tp, :pp, :st, :src, :note, :c, :c)"),
        {"u": str(user.id) if user else None, "n": (name or getattr(user, "name", "") or "")[:80],
         "ph": (phone or getattr(user, "phone", "") or "")[:32], "d": day, "s": start, "e": start + minutes, "p": people,
         "t": q.total, "b": q.bonus, "tp": q.to_pay, "pp": q.prepay if source == "site" else 0, "st": status, "src": source,
         "note": note[:300], "c": stamp})
    booking_id = await db.scalar(text("SELECT MAX(id) FROM banya_bookings WHERE day = :d AND start_min = :s AND created_at = :c"),
                                 {"d": day, "s": start, "c": stamp})
    if q.bonus:
        try:
            await spend_bonus(db, user, booking_id, q.bonus)
        except Exception as exc:
            await db.rollback()
            logger.warning("[Banya] bonus spend failed: %r", exc)
            raise BanyaError("Бонусы сейчас списать не получилось — забронируйте без бонусов") from None
    await db.commit()
    return await booking_view(db, booking_id)


def _view(r, settings: dict) -> dict:
    return {"id": r.id, "code": f"BN-{r.id}", "day": r.day, "start": clock(r.start_min), "end": clock(r.end_min),
            "minutes": r.end_min - r.start_min, "people": r.people, "total": r.total, "bonus": r.bonus, "to_pay": r.to_pay,
            "prepay": r.prepay, "rest": r.to_pay - r.prepay, "status": r.status, "status_ru": STATUS_RU.get(r.status, r.status),
            "source": r.source, "name": r.name, "kaspi_phone": settings["kaspi_phone"], "kaspi_name": settings["kaspi_name"],
            "hold_until": _hold_until(r, settings)}


def _hold_until(r, settings: dict) -> Optional[str]:
    if r.status != "pending" or r.source != "site":
        return None
    return (datetime.fromisoformat(r.created_at) + timedelta(minutes=settings["hold_min"])).strftime("%H:%M")


async def booking_view(db, booking_id: int) -> dict:
    row = (await db.execute(text("SELECT * FROM banya_bookings WHERE id = :i"), {"i": booking_id})).first()
    return _view(row, await get_settings(db)) if row else {}


async def own_bookings(db, user_id: str) -> list[dict]:
    settings = await get_settings(db)
    rows = (await db.execute(text("SELECT * FROM banya_bookings WHERE user_id = :u ORDER BY day DESC, start_min DESC LIMIT 20"),
                             {"u": user_id})).all()
    return [_view(r, settings) for r in rows]


async def cancel_by_client(db, user_id: str, booking_id: int) -> dict:
    row = (await db.execute(text("SELECT * FROM banya_bookings WHERE id = :i AND user_id = :u"), {"i": booking_id, "u": user_id})).first()
    if not row or row.status not in HOLDING:
        raise BanyaError("Эту бронь уже нельзя отменить")
    await _close(db, row, "cancelled")
    if row.status == "confirmed":
        settings = await get_settings(db)
        await owner_note(db, f"❗ Клиент отменил подтверждённую бронь {row_code(row)} ({html.escape(row.name or '')}, {row.phone}) "
                             f"на {human_day(row.day)} {clock(row.start_min)}. Предоплата {money(row.prepay)} — решите сами: "
                             f"вернуть или перенести (бесплатная отмена — за {settings['free_cancel_hours']} ч).")
    return await booking_view(db, booking_id)


async def _close(db, row, status: str) -> None:
    """Cancel, expire or mark a booking; a booking that never took place gives its bonuses back."""
    changed = (await db.execute(text("UPDATE banya_bookings SET status = :s, updated_at = :t WHERE id = :i AND status IN ('pending', 'confirmed')"),
                                {"s": status, "t": now_iso(), "i": row.id})).rowcount
    if changed and row.bonus and status in ("cancelled", "expired"):
        await restore_bonus(db, row.user_id, row.id)
    if changed and row.user_id and status in ("cancelled", "expired"):
        await _notify_client(db, row, "Бронь бани снята" if status == "expired" else "Бронь бани отменена",
                             ("Предоплата не пришла вовремя, время освободилось." if status == "expired" else "Время освободилось.")
                             + (" Бонусы вернулись на счёт." if row.bonus else ""))
    await db.commit()


def row_code(row) -> str:
    return f"BN-{row.id}"


def human_day(day: str) -> str:
    d = date.fromisoformat(day)
    names = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"]
    return f"{d.day:02d}.{d.month:02d} ({names[d.weekday()]})"


# ---------------- bonuses (the Дам Алем wallet) ----------------
async def bonus_balance(db, user) -> int:
    try:
        from services import loyalty
        acc = await loyalty.account(db, user.id)
        await loyalty.expire(db, acc)
        return int(acc.bonus_balance) if acc.enabled else 0
    except Exception as exc:
        logger.info("[Banya] no bonus account: %r", exc)
        return 0


async def spend_bonus(db, user, booking_id: int, points: int) -> None:
    from services import loyalty
    await loyalty.policy(db, lock=True)
    acc = await loyalty.account(db, user.id)
    entry = await loyalty.post(db, acc, "SPEND", -points, f"banya-spend:{booking_id}", f"Баня, бронь BN-{booking_id}",
                               details={"banya_booking": booking_id})
    await loyalty.consume(db, acc, entry, points)


async def restore_bonus(db, user_id: Optional[str], booking_id: int) -> None:
    if not user_id:
        return
    from models.user_management import Bonus
    from models.loyalty import BonusAllocation, BonusLot
    from sqlalchemy import select
    from services import loyalty
    original = await db.scalar(select(Bonus).where(Bonus.idempotency_key == f"banya-spend:{booking_id}"))
    key = f"banya-restore:{booking_id}"
    if not original or await db.scalar(select(Bonus.id).where(Bonus.idempotency_key == key)):
        return
    acc = await loyalty.account(db, user_id, internal=True)
    allocations = (await db.scalars(select(BonusAllocation).where(BonusAllocation.debit_id == original.id))).all()
    for a in allocations:   # each part comes back with its own expiry, as the food orders do
        lot = await db.get(BonusLot, a.lot_id)
        await loyalty.post(db, acc, "REVERSAL", a.amount, f"{key}:{a.id}", f"Возврат бонусов, баня BN-{booking_id}",
                           expires_at=lot.expires_at, details={"reversal_of": original.id})
    await loyalty.post(db, acc, "REVERSAL", 0 if allocations else -original.points, key, f"Возврат бонусов, баня BN-{booking_id}")


# ---------------- owner: Telegram cards and the books ----------------
def booking_buttons(row) -> dict:
    if row.status == "pending":
        return {"inline_keyboard": [[{"text": "✅ Предоплата пришла", "callback_data": f"bn:ok:{row.id}"},
                                     {"text": "❌ Отменить", "callback_data": f"bn:no:{row.id}"}]]}
    if row.status == "confirmed":
        rest = row.to_pay - row.prepay
        return {"inline_keyboard": [[{"text": f"💵 Остаток {money(rest)} наличными", "callback_data": f"bn:rc:{row.id}"}],
                                    [{"text": f"📱 Остаток {money(rest)} на Kaspi", "callback_data": f"bn:rk:{row.id}"}],
                                    [{"text": "🚫 Не пришли", "callback_data": f"bn:ns:{row.id}"}]]}
    return {"inline_keyboard": []}


def booking_card(row, settings: dict) -> str:
    extra = max(0, row.people - settings["people_included"])
    lines = [f"🧖 <b>Баня: бронь {row_code(row)}</b> — {STATUS_RU.get(row.status, row.status)}",
             f"{human_day(row.day)}, {clock(row.start_min)}–{clock(row.end_min)} ({(row.end_min - row.start_min) / 60:g} ч)",
             f"{html.escape(row.name or 'Без имени')} · {html.escape(row.phone or '')}",
             f"Человек: {row.people}" + (f" (+{extra} доплата)" if extra else ""),
             f"Сумма: {money(row.total)}" + (f", бонусами {money(row.bonus)}" if row.bonus else "") + f" → к оплате {money(row.to_pay)}"]
    if row.prepay:
        lines.append(f"Предоплата на Kaspi: <b>{money(row.prepay)}</b> (комментарий {row_code(row)}), остаток на месте {money(row.to_pay - row.prepay)}")
    if row.note:
        lines.append(f"Комментарий: {html.escape(row.note)}")
    return "\n".join(lines)


async def owner_note(db, body: str, topic: str = TOPIC_BOOKINGS, buttons: Optional[dict] = None) -> None:
    from services.news_agent import approval_chat, bot_token, owner_send
    if not bot_token() or not approval_chat():
        return
    payload: dict = {"text": body, "parse_mode": "HTML"}
    if buttons:
        payload["reply_markup"] = buttons
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            await owner_send(client, topic, "sendMessage", payload)
    except Exception as exc:
        logger.warning("[Banya] owner message failed: %r", exc)


async def notify_new(db, booking_id: int) -> None:
    row = (await db.execute(text("SELECT * FROM banya_bookings WHERE id = :i"), {"i": booking_id})).first()
    if row:
        await owner_note(db, booking_card(row, await get_settings(db)), buttons=booking_buttons(row))


async def _notify_client(db, row, title: str, body: str) -> None:
    if not row.user_id:
        return
    from services.user_notifications import enqueue_notification
    await enqueue_notification(db, user_id=row.user_id, category="banya", key=f"banya:{row.id}:{title}",
                               title=title, body=body, path="/banya")


async def add_cash(db, *, kind: str, category: str, amount: int, method: str = "", booking_id: Optional[int] = None,
                   note: str = "", day: Optional[str] = None) -> None:
    await db.execute(text("INSERT INTO banya_cash (day, kind, category, amount, method, booking_id, note, created_at) "
                          "VALUES (:d, :k, :c, :a, :m, :b, :n, :t)"),
                     {"d": day or now().date().isoformat(), "k": kind, "c": category[:40], "a": amount, "m": method,
                      "b": booking_id, "n": note[:160], "t": now_iso()})


async def owner_decide(db, action: str, booking_id: int) -> tuple[str, Optional[Any]]:
    """The owner's button on a booking card: (answer, the booking row after it)."""
    row = (await db.execute(text("SELECT * FROM banya_bookings WHERE id = :i"), {"i": booking_id})).first()
    if not row:
        return "Бронь не найдена", None
    if action == "ok":
        if row.status != "pending":
            return f"Уже: {STATUS_RU.get(row.status)}", row
        await db.execute(text("UPDATE banya_bookings SET status = 'confirmed', updated_at = :t WHERE id = :i"), {"t": now_iso(), "i": row.id})
        if row.prepay:
            await add_cash(db, kind="income", category="Предоплата", amount=row.prepay, method="kaspi", booking_id=row.id)
        await _notify_client(db, row, "Баня забронирована ✅", f"{human_day(row.day)}, {clock(row.start_min)}–{clock(row.end_min)}. "
                                                              f"Остаток на месте: {money(row.to_pay - row.prepay)}. Ждём вас!")
        answer = "Бронь подтверждена, клиенту ушло уведомление"
    elif action == "no":
        if row.status not in HOLDING:
            return f"Уже: {STATUS_RU.get(row.status)}", row
        await _close(db, row, "cancelled")
        answer = "Бронь отменена, время свободно"
    elif action in ("rc", "rk", "ns"):
        if row.status != "confirmed":
            return f"Уже: {STATUS_RU.get(row.status)}", row
        status = "no_show" if action == "ns" else "done"
        await db.execute(text("UPDATE banya_bookings SET status = :s, paid_rest = :p, updated_at = :t WHERE id = :i"),
                         {"s": status, "p": None if action == "ns" else ("cash" if action == "rc" else "kaspi"), "t": now_iso(), "i": row.id})
        rest = row.to_pay - row.prepay
        if action != "ns" and rest > 0:
            await add_cash(db, kind="income", category="Сеанс", amount=rest, method="cash" if action == "rc" else "kaspi", booking_id=row.id)
        answer = "Записал: не пришли" if action == "ns" else f"Записал остаток {money(rest)}"
    else:
        return "Неизвестная кнопка", row
    await db.commit()
    return answer, (await db.execute(text("SELECT * FROM banya_bookings WHERE id = :i"), {"i": booking_id})).first()


async def schedule(db, day: str) -> list:
    return (await db.execute(text("SELECT * FROM banya_bookings WHERE day = :d AND status IN ('pending', 'confirmed', 'done') ORDER BY start_min"),
                             {"d": day})).all()


async def money_report(db, since: str, until: str) -> dict:
    rows = (await db.execute(text("SELECT kind, category, method, SUM(amount) AS s FROM banya_cash WHERE day >= :a AND day <= :b "
                                  "GROUP BY kind, category, method"), {"a": since, "b": until})).all()
    income = sum(r.s for r in rows if r.kind == "income")
    expense = sum(r.s for r in rows if r.kind == "expense")
    sessions = (await db.execute(text("SELECT COUNT(*) AS n, COALESCE(SUM(end_min - start_min), 0) AS m, COALESCE(SUM(bonus), 0) AS b "
                                      "FROM banya_bookings WHERE day >= :a AND day <= :b AND status IN ('confirmed', 'done')"),
                                 {"a": since, "b": until})).first()
    by_cat: dict[str, int] = {}
    for r in rows:
        if r.kind == "expense":
            by_cat[r.category] = by_cat.get(r.category, 0) + r.s
    kaspi = sum(r.s for r in rows if r.kind == "income" and r.method == "kaspi")
    return {"income": income, "expense": expense, "profit": income - expense, "kaspi": kaspi, "cash": income - kaspi,
            "sessions": sessions.n or 0, "hours": (sessions.m or 0) / 60, "bonus": sessions.b or 0, "expenses": by_cat}


def report_text(title: str, rep: dict) -> str:
    costs = ", ".join(f"{k} {money(v)}" for k, v in sorted(rep["expenses"].items(), key=lambda kv: -kv[1])) or "—"
    return (f"🧖 <b>Баня — {title}</b>\n"
            f"Сеансов: {rep['sessions']} ({rep['hours']:g} ч)\n"
            f"Приход: {money(rep['income'])} (Kaspi {money(rep['kaspi'])}, наличные {money(rep['cash'])})\n"
            f"Бонусами оплачено: {money(rep['bonus'])}\n"
            f"Расходы: {money(rep['expense'])} — {html.escape(costs)}\n"
            f"<b>Прибыль: {money(rep['profit'])}</b>")


async def tick(db) -> None:
    """Every minute: lapse unpaid holds; once in the evening send the day to the owner."""
    for booking_id in await expire_holds(db):
        await owner_note(db, f"⌛ Бронь BN-{booking_id} снята — предоплата не пришла вовремя.")
    moment = now()
    settings = await get_settings(db)
    today = moment.date().isoformat()
    if moment.hour >= 23 and settings["last_report"] != today:
        await save_settings(db, {"last_report": today})
        rep = await money_report(db, today, today)
        if rep["sessions"] or rep["income"] or rep["expense"]:
            await owner_note(db, report_text("итоги дня", rep), topic=TOPIC_REPORTS)


async def run_forever(session_maker, every: float = 60.0) -> None:
    import asyncio
    from core.deploy_safety import external_side_effects_allowed
    while True:
        try:
            if external_side_effects_allowed():
                async with session_maker() as db:
                    await tick(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("[Banya] loop error: %r", exc)
        await asyncio.sleep(every)
