"""Contest entries go to the owner in Telegram with their photos and two buttons: publish or reject.

The owner does not open the admin panel: a new or changed entry arrives in the «Объявления на проверку» topic,
«✅ Опубликовать» puts it on /konkurs, «❌ Отклонить» hides it; the participant gets a cabinet notification either way.
"""
from __future__ import annotations

import html
import logging
import re
from typing import Any, Optional

import httpx
from sqlalchemy import text

from services import contest

STATUS_RU = {"pending": "⏳ ждёт проверки", "published": "✅ опубликована", "rejected": "❌ отклонена"}

logger = logging.getLogger(__name__)

NOMINATION_RU = {"yard": "Двор", "house": "Дом", "window": "Окно или балкон", "snowman": "Снеговик", "pet": "Питомец"}
CALLBACK_RE = re.compile(r"ct:([pr]):(\d+)")
REJECT_REASON = "Заявка не подходит под условия конкурса"
TOPIC = "ads"


def card_text(entry: dict, author: str, phone: str = "", status: str = "") -> str:
    lines = [f"🎄 <b>Заявка на конкурс №{entry['id']}</b>",
             f"Номинация: <b>{NOMINATION_RU.get(entry['nomination'], entry['nomination'])}</b>",
             f"Название: {html.escape(entry['title'])}", f"Улица: {html.escape(entry['street'])}"]
    if entry["about"]:
        lines.append(f"О заявке: {html.escape(entry['about'][:400])}")
    who = " · ".join(x for x in (html.escape(author), html.escape(phone)) if x)
    if who:
        lines.append(f"Подал(а): {who}")
    if status:
        lines.append(f"\nСтатус: <b>{status}</b>")
    return "\n".join(lines)


async def author_of(db, user_id: str) -> tuple[str, str]:
    row = (await db.execute(text("SELECT name, phone FROM users WHERE id = :u"), {"u": user_id})).first()
    return (row.name or "", row.phone or "") if row else ("", "")


def buttons(entry_id: int) -> dict:
    return {"inline_keyboard": [[{"text": "✅ Опубликовать", "callback_data": f"ct:p:{entry_id}"},
                                 {"text": "❌ Отклонить", "callback_data": f"ct:r:{entry_id}"}]]}


async def notify_owner(db, entry: dict) -> None:
    """Photos first (an album when there are several), then the card with the buttons."""
    from services.news_agent import approval_chat, bot_token, owner_send
    if not bot_token() or not approval_chat():
        return
    author, phone = await author_of(db, entry["user_id"])
    photos = [p for p in [await contest.photo_bytes(db, key) for key in entry["photos"][:5]] if p]
    try:
        async with httpx.AsyncClient(timeout=40) as client:
            if len(photos) > 1:
                media = [{"type": "photo", "media": f"attach://p{i}"} for i in range(len(photos))]
                await owner_send(client, TOPIC, "sendMediaGroup", {"media": media}, 60,
                                 files={f"p{i}": (f"p{i}.jpg", data, "image/jpeg") for i, data in enumerate(photos)})
            if len(photos) == 1:
                await owner_send(client, TOPIC, "sendPhoto", {"caption": card_text(entry, author, phone, STATUS_RU["pending"]), "parse_mode": "HTML",
                                 "reply_markup": buttons(entry["id"])}, 60, files={"photo": ("p.jpg", photos[0], "image/jpeg")})
            else:
                await owner_send(client, TOPIC, "sendMessage", {"text": card_text(entry, author, phone, STATUS_RU["pending"]), "parse_mode": "HTML",
                                 "reply_markup": buttons(entry["id"])})
    except Exception as exc:
        logger.warning("[ContestTG] owner card failed: %r", exc)


async def decide(db, entry_id: int, publish: bool) -> str:
    row = (await db.execute(text("SELECT id, user_id, status, title FROM contest_entries WHERE id = :id"), {"id": entry_id})).first()
    if not row:
        return "Заявка не найдена — возможно, участник её удалил"
    status = "published" if publish else "rejected"
    if row.status == status:
        return "Уже опубликована" if publish else "Уже отклонена"
    await contest.admin_update(db, entry_id, {"status": status, "reason": None if publish else REJECT_REASON})
    from services.user_notifications import enqueue_notification
    title, body = (("Ваша заявка на конкурс опубликована 🎄", f"«{row.title}» уже на странице конкурса. Голосование — с 28 декабря, зовите соседей!")
                   if publish else ("Заявка на конкурс не принята", f"«{row.title}»: {REJECT_REASON.lower()}. Можно исправить и отправить заново."))
    await enqueue_notification(db, user_id=row.user_id, category="contest", key=f"contest-{status}:{entry_id}",
                               title=title, body=body, path="/konkurs")
    await db.commit()
    return "Опубликовано на сайте, участнику пришло уведомление" if publish else "Отклонено, участнику пришло уведомление"


async def handle_callback(db, client: httpx.AsyncClient, data: str, chat_id: Any, message: dict) -> Optional[str]:
    from services.news_agent import tg
    match = CALLBACK_RE.fullmatch(data or "")
    if not match:
        return None
    answer = await decide(db, int(match.group(2)), match.group(1) == "p")
    entry_id, publish = int(match.group(2)), match.group(1) == "p"
    row = (await db.execute(text("SELECT * FROM contest_entries WHERE id = :id"), {"id": entry_id})).first()
    mark = "✅ Опубликовано" if publish else "❌ Отклонено"
    markup = {"inline_keyboard": [[{"text": mark, "callback_data": "ct:x"},
                                   {"text": "↩ Изменить", "callback_data": f"ct:{'r' if publish else 'p'}:{entry_id}"}]]}
    target = {"chat_id": chat_id, "message_id": message.get("message_id")}
    try:
        if row:
            author, phone = await author_of(db, row.user_id)
            body = card_text(contest._row(row), author, phone, STATUS_RU.get(row.status, row.status))
            field, method = ("caption", "editMessageCaption") if message.get("photo") else ("text", "editMessageText")
            await tg(client, method, {**target, field: body, "parse_mode": "HTML", "reply_markup": markup})
        else:
            await tg(client, "editMessageReplyMarkup", {**target, "reply_markup": markup})
    except Exception as exc:
        logger.info("[ContestTG] could not update the card: %r", exc)
    return answer


async def summary_text(db) -> str:
    """/konkurs: every entry with its status, who applied and the votes so far."""
    await contest.ensure_tables(db)
    settings = await contest.get_settings(db)
    votes = await contest._votes(db)
    rows = (await db.execute(text(
        "SELECT e.*, u.name AS user_name, u.phone AS user_phone FROM contest_entries e "
        "LEFT JOIN users u ON u.id = e.user_id ORDER BY e.nomination, e.id"))).all()
    head = (f"🎄 <b>Конкурс «Новогодняя Сортировка»</b>\nЗаявки: {settings['apply_from'][8:10]}.{settings['apply_from'][5:7]}–"
            f"{settings['apply_to'][8:10]}.{settings['apply_to'][5:7]} · голосование: {settings['vote_from'][8:10]}.{settings['vote_from'][5:7]}–"
            f"{settings['vote_to'][8:10]}.{settings['vote_to'][5:7]}")
    if not rows:
        return head + "\n\nЗаявок пока нет."
    counts = {k: sum(1 for r in rows if r.status == k) for k in STATUS_RU}
    lines = [head, "Всего: " + " · ".join(f"{STATUS_RU[k]} — {n}" for k, n in counts.items() if n), ""]
    nomination = None
    for r in rows:
        if r.nomination != nomination:
            nomination = r.nomination
            lines.append(f"<b>{NOMINATION_RU.get(nomination, nomination)}</b>")
        who = " · ".join(x for x in (html.escape(r.user_name or ""), html.escape(r.user_phone or "")) if x)
        lines.append(f"№{r.id} «{html.escape(r.title or '')}», {html.escape(r.street or '')} — {STATUS_RU.get(r.status, r.status)}"
                     f"{f', голосов: {votes.get(r.id, 0)}' if r.status == 'published' else ''}\n    {who}")
    lines.append("\nСтраница конкурса: sortirovka24.kz/konkurs")
    return "\n".join(lines)


async def summary_command(db, client: httpx.AsyncClient, message: dict) -> None:
    from services.news_agent import may_decide, tg
    chat_id = str((message.get("chat") or {}).get("id", ""))
    if not await may_decide(client, db, chat_id, str((message.get("from") or {}).get("id", ""))):
        return
    thread = {"message_thread_id": message["message_thread_id"]} if message.get("message_thread_id") else {}
    await tg(client, "sendMessage", {"chat_id": chat_id, "text": (await summary_text(db))[:4000], "parse_mode": "HTML", **thread})
