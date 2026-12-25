"""The owner runs the bathhouse from Telegram: booking buttons and /баня commands for the schedule and the books."""
from __future__ import annotations

import html
import re
from datetime import date, timedelta

import httpx
from sqlalchemy import text

from services import banya as svc

HELP = ("Команды бани:\n"
        "/баня — расписание и деньги за сегодня\n"
        "/баня завтра — расписание на завтра\n"
        "/баня месяц — итоги за месяц\n"
        "/баня расход 5000 дрова — записать расход\n"
        "/баня продажа 1000 веник — продажа (наличные; добавьте kaspi, если на Kaspi)\n"
        "/баня запись 26.12 19:00 2 5 87001234567 Имя — бронь по телефону: дата, время, часов, человек\n"
        "/баня закрыть 26.12 10:00-14:00 ремонт — закрыть время\n"
        "/баня часы 10:00-02:00 — часы работы\n"
        "/баня открыть | скрыть — показать баню жителям или спрятать")


def is_command(message: dict) -> bool:
    first = str(message.get("text") or "").strip().split(maxsplit=1)
    return bool(first) and first[0].split("@")[0].lower() in ("/banya", "/баня")


def _day(word: str) -> str:
    """26.12 or 26.12.2026 → ISO; the nearest such date from today on."""
    m = re.fullmatch(r"(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?", word)
    if not m:
        raise svc.BanyaError("Дата — как 26.12")
    today = svc.now().date()
    year = int(m.group(3)) if m.group(3) else today.year
    d = date(year, int(m.group(2)), int(m.group(1)))
    if not m.group(3) and d < today:
        d = date(year + 1, d.month, d.day)
    return d.isoformat()


def _minutes(word: str) -> int:
    m = re.fullmatch(r"(\d{1,2})[:.](\d{2})", word)
    if not m or int(m.group(1)) > 23 or int(m.group(2)) not in (0, 30):
        raise svc.BanyaError("Время — как 19:00 или 19:30")
    return int(m.group(1)) * 60 + int(m.group(2))


def _amount(word: str) -> int:
    if not word.isdigit() or not 0 < int(word) <= 10_000_000:
        raise svc.BanyaError("Сумма — числом, например 5000")
    return int(word)


async def schedule_text(db, day: str) -> str:
    rows = await svc.schedule(db, day)
    blocks = (await db.execute(text("SELECT start_min, end_min, reason FROM banya_blocks WHERE day = :d ORDER BY start_min"), {"d": day})).all()
    lines = [f"🗓 <b>Баня, {svc.human_day(day)}</b>"]
    for r in rows:
        icon = {"pending": "⏳", "confirmed": "✅", "done": "✔️"}.get(r.status, "•")
        lines.append(f"{icon} {svc.clock(r.start_min)}–{svc.clock(r.end_min)} · {r.people} чел · {html.escape(r.name or '')} {html.escape(r.phone or '')} · {svc.money(r.to_pay)}")
    for b in blocks:
        lines.append(f"🔒 {svc.clock(b.start_min)}–{svc.clock(b.end_min)} закрыто{(': ' + html.escape(b.reason)) if b.reason else ''}")
    if len(lines) == 1:
        lines.append("Броней нет")
    return "\n".join(lines)


async def answer(db, args: list[str]) -> str:
    word = args[0].lower() if args else ""
    today = svc.now().date()
    try:
        if not word:
            rep = await svc.money_report(db, today.isoformat(), today.isoformat())
            settings = await svc.get_settings(db)
            state = "видна жителям" if settings["enabled"] else "скрыта — видите только вы"
            return f"{await schedule_text(db, today.isoformat())}\n\n{svc.report_text('сегодня', rep)}\n\nСтраница бани {state}.\n\n{HELP}"
        if word == "завтра":
            return await schedule_text(db, (today + timedelta(days=1)).isoformat())
        if re.fullmatch(r"\d{1,2}\.\d{1,2}(\.\d{4})?", word):
            return await schedule_text(db, _day(word))
        if word == "месяц":
            rep = await svc.money_report(db, today.replace(day=1).isoformat(), today.isoformat())
            return svc.report_text(f"с 1 по {today.day:02d}.{today.month:02d}", rep)
        if word == "расход" and len(args) >= 3:
            await svc.add_cash(db, kind="expense", category=" ".join(args[2:]).capitalize(), amount=_amount(args[1]))
            await db.commit()
            return f"✅ Расход {svc.money(int(args[1]))}: {html.escape(' '.join(args[2:]))}"
        if word == "продажа" and len(args) >= 3:
            method = "kaspi" if args[-1].lower() in ("kaspi", "каспи") else "cash"
            what = " ".join(a for a in args[2:] if a.lower() not in ("kaspi", "каспи")) or "Продажа"
            await svc.add_cash(db, kind="income", category=what.capitalize(), amount=_amount(args[1]), method=method)
            await db.commit()
            return f"✅ Продажа {svc.money(int(args[1]))}: {html.escape(what)} ({'Kaspi' if method == 'kaspi' else 'наличные'})"
        if word == "запись" and len(args) >= 5:
            day, start = _day(args[1]), _minutes(args[2])
            hours = float(args[3].replace(",", "."))
            people = int(args[4])
            phone = args[5] if len(args) > 5 else ""
            name = " ".join(args[6:]) if len(args) > 6 else "По телефону"
            made = await svc.create_booking(db, None, day=day, start=start, minutes=int(hours * 60), people=people,
                                            name=name, phone=phone, source="phone")
            return f"✅ Записал {made['code']}: {svc.human_day(day)} {made['start']}–{made['end']}, {people} чел, {svc.money(made['to_pay'])}"
        if word == "закрыть" and len(args) >= 3:
            day = _day(args[1])
            a, b = args[2].split("-", 1)
            start, end = _minutes(a), _minutes(b)
            end += 1440 if end <= start else 0
            await db.execute(text("INSERT INTO banya_blocks (day, start_min, end_min, reason, created_at) VALUES (:d, :s, :e, :r, :t)"),
                             {"d": day, "s": start, "e": end, "r": " ".join(args[3:])[:120], "t": svc.now_iso()})
            await db.commit()
            return f"🔒 Закрыл {svc.human_day(day)} {svc.clock(start)}–{svc.clock(end)}"
        if word == "часы" and len(args) == 2 and "-" in args[1]:
            a, b = args[1].split("-", 1)
            _minutes(a), _minutes(b)
            await svc.save_settings(db, {"open": a.replace(".", ":").zfill(5), "close": b.replace(".", ":").zfill(5)})
            return f"✅ Часы работы: {a}–{b}"
        if word in ("открыть", "скрыть"):
            await svc.save_settings(db, {"enabled": word == "открыть"})
            return "✅ Баня видна всем жителям" if word == "открыть" else "🔒 Баня скрыта — видите только вы"
    except svc.BanyaError as exc:
        return f"⚠️ {exc}"
    except (ValueError, IndexError):
        return f"⚠️ Не понял команду.\n\n{HELP}"
    return HELP


async def handle(db, client: httpx.AsyncClient, message: dict) -> None:
    from services.news_agent import may_decide, tg
    chat_id = str((message.get("chat") or {}).get("id", ""))
    if not await may_decide(client, db, chat_id, str((message.get("from") or {}).get("id", ""))):
        return
    thread = {"message_thread_id": message["message_thread_id"]} if message.get("message_thread_id") else {}
    await tg(client, "sendMessage", {"chat_id": chat_id, "text": (await answer(db, str(message.get("text") or "").split()[1:]))[:4000],
                                     "parse_mode": "HTML", **thread})


async def handle_callback(db, client: httpx.AsyncClient, data: str, chat_id, message: dict):
    from services.news_agent import tg
    m = re.fullmatch(r"bn:(ok|no|rc|rk|ns):(\d+)", data or "")
    if not m:
        return None
    reply, row = await svc.owner_decide(db, m.group(1), int(m.group(2)))
    if row is not None:
        try:
            await tg(client, "editMessageText", {"chat_id": chat_id, "message_id": message.get("message_id"), "parse_mode": "HTML",
                                                 "text": svc.booking_card(row, await svc.get_settings(db)), "reply_markup": svc.booking_buttons(row)})
        except Exception:
            pass
    return reply
