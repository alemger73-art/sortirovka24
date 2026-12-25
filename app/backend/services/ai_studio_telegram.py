"""The owner runs the studio from Telegram: /ai — the numbers; /ai открыть | закрыть | наценка 3 | подарить 8700… 500."""
from __future__ import annotations

import html
import re
from datetime import timedelta

import httpx
from sqlalchemy import text

from services import ai_studio as svc

HELP = ("Команды ИИ-студии:\n"
        "/ai — сводка за сегодня и 30 дней\n"
        "/ai открыть — показать студию жителям\n"
        "/ai закрыть — спрятать (останется только у вас)\n"
        "/ai наценка 3 — цена = себестоимость × курс × наценка\n"
        "/ai подарок 60 — кредиты за первый вход (0 — выключить)\n"
        "/ai подарить 87001234567 500 — начислить кредиты человеку")


def is_command(message: dict) -> bool:
    first = str(message.get("text") or "").strip().split(maxsplit=1)
    return bool(first) and first[0].split("@")[0].lower() in ("/ai", "/ии")


async def _user_by_phone(db, phone: str):
    digits = re.sub(r"\D", "", phone)[-10:]
    if len(digits) != 10:
        return None
    rows = (await db.execute(text("SELECT id, name, phone FROM users WHERE phone LIKE :p"), {"p": f"%{digits}"})).all()
    return rows[0] if len(rows) == 1 else None


async def answer(db, args: list[str]) -> str:
    """What the bot says back to one command."""
    word = args[0].lower() if args else ""
    if not word:
        moment = svc.now()
        today = await svc.day_stats(db, moment.replace(hour=0, minute=0, second=0).isoformat(timespec="seconds"))
        month = await svc.day_stats(db, (moment - timedelta(days=30)).isoformat(timespec="seconds"))
        settings = await svc.get_settings(db)
        state = "открыта для всех" if settings["enabled"] else "скрыта, видите только вы"
        key = "ключ fal.ai есть" if svc.fal_client.enabled() else "⚠️ ключа fal.ai нет — генерации не идут"
        return (f"{svc.stats_text('сегодня', today)}\n\n{svc.stats_text('30 дней', month)}\n\n"
                f"Студия {state}; {key}. Наценка ×{settings['markup']:g}, подарок за вход {settings['welcome_credits']}.\n\n{HELP}")
    if word in ("открыть", "закрыть"):
        await svc.save_settings(db, {"enabled": word == "открыть"})
        return "✅ Студия открыта для всех жителей" if word == "открыть" else "🔒 Студия скрыта — видите только вы"
    if word == "наценка" and len(args) == 2:
        try:
            value = float(args[1].replace(",", "."))
        except ValueError:
            value = 0
        if not 1 <= value <= 10:
            return "Наценка — число от 1 до 10, например: /ai наценка 2.5"
        await svc.save_settings(db, {"markup": value})
        return f"✅ Наценка ×{value:g}. Новые цены уже на сайте."
    if word == "подарок" and len(args) == 2 and args[1].isdigit():
        await svc.save_settings(db, {"welcome_credits": int(args[1])})
        return f"✅ Подарок за первый вход: {args[1]} кредитов" if int(args[1]) else "✅ Подарок за первый вход выключен"
    if word == "подарить" and len(args) == 3 and args[2].isdigit() and 0 < int(args[2]) <= 50000:
        person = await _user_by_phone(db, args[1])
        if not person:
            return "Не нашёл одного человека с таким номером на сайте"
        await svc.gift(db, str(person.id), int(args[2]), "from-owner")
        return f"✅ {html.escape(person.name or person.phone)}: +{args[2]} кредитов"
    return HELP


async def handle(db, client: httpx.AsyncClient, message: dict) -> None:
    from services.news_agent import may_decide, tg
    chat_id = str((message.get("chat") or {}).get("id", ""))
    if not await may_decide(client, db, chat_id, str((message.get("from") or {}).get("id", ""))):
        return
    args = str(message.get("text") or "").split()[1:]
    thread = {"message_thread_id": message["message_thread_id"]} if message.get("message_thread_id") else {}
    await tg(client, "sendMessage", {"chat_id": chat_id, "text": (await answer(db, args))[:4000], "parse_mode": "HTML", **thread})
