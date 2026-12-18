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

logger = logging.getLogger(__name__)

NOMINATION_RU = {"yard": "Двор", "house": "Дом", "window": "Окно или балкон", "snowman": "Снеговик", "pet": "Питомец"}
CALLBACK_RE = re.compile(r"ct:([pr]):(\d+)")
REJECT_REASON = "Заявка не подходит под условия конкурса"
TOPIC = "ads"


def card_text(entry: dict, author: str) -> str:
    lines = [f"🎄 <b>Заявка на конкурс №{entry['id']}</b>",
             f"Номинация: <b>{NOMINATION_RU.get(entry['nomination'], entry['nomination'])}</b>",
             f"Название: {html.escape(entry['title'])}", f"Улица: {html.escape(entry['street'])}"]
    if entry["about"]:
        lines.append(f"О заявке: {html.escape(entry['about'][:400])}")
    if author:
        lines.append(f"Участник: {html.escape(author)}")
    return "\n".join(lines)


def buttons(entry_id: int) -> dict:
    return {"inline_keyboard": [[{"text": "✅ Опубликовать", "callback_data": f"ct:p:{entry_id}"},
                                 {"text": "❌ Отклонить", "callback_data": f"ct:r:{entry_id}"}]]}


async def notify_owner(db, entry: dict) -> None:
    """Photos first (an album when there are several), then the card with the buttons."""
    from services.news_agent import approval_chat, bot_token, owner_send
    if not bot_token() or not approval_chat():
        return
    author = (await db.execute(text("SELECT name FROM users WHERE id = :u"), {"u": entry["user_id"]})).scalar() or ""
    photos = [p for p in [await contest.photo_bytes(db, key) for key in entry["photos"][:5]] if p]
    try:
        async with httpx.AsyncClient(timeout=40) as client:
            if len(photos) > 1:
                media = [{"type": "photo", "media": f"attach://p{i}"} for i in range(len(photos))]
                await owner_send(client, TOPIC, "sendMediaGroup", {"media": media}, 60,
                                 files={f"p{i}": (f"p{i}.jpg", data, "image/jpeg") for i, data in enumerate(photos)})
            if len(photos) == 1:
                await owner_send(client, TOPIC, "sendPhoto", {"caption": card_text(entry, author), "parse_mode": "HTML",
                                 "reply_markup": buttons(entry["id"])}, 60, files={"photo": ("p.jpg", photos[0], "image/jpeg")})
            else:
                await owner_send(client, TOPIC, "sendMessage", {"text": card_text(entry, author), "parse_mode": "HTML",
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
    mark = "✅ Опубликовано" if match.group(1) == "p" else "❌ Отклонено"
    try:
        await tg(client, "editMessageReplyMarkup", {"chat_id": chat_id, "message_id": message.get("message_id"),
                 "reply_markup": {"inline_keyboard": [[{"text": mark, "callback_data": "ct:x"},
                                                       {"text": "↩ Изменить", "callback_data": f"ct:{'r' if match.group(1) == 'p' else 'p'}:{match.group(2)}"}]]}})
    except Exception as exc:
        logger.info("[ContestTG] could not update buttons: %r", exc)
    return answer
