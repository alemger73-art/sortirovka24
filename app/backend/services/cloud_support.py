"""Replies on the official DAM ALEM number (Meta Cloud API) while its menu bot is off.

People answer the New Year mailing there. «Стоп»/«Старт» switch the mailings off/on; any other text gets the
«Сортировка 24» support brain (same prompt, knowledge and the person's own bonus balance); a question the bot
cannot settle goes to the owner in Telegram. Media are not read here: the person is asked to write in text.
"""
from __future__ import annotations

import html
import logging
import time

import httpx

from services import pos_bonus, support_bot
from services.whatsapp_ai_bot.cloud_api import WhatsAppCloudClient

logger = logging.getLogger(__name__)

NOT_TEXT = ("Здравствуйте! 🙌 Пока на этом номере я понимаю только текст. Напишите, пожалуйста, вопрос словами — "
            "или в WhatsApp «Сортировки 24»: +7 700 428 02 80.")


def is_own_number(wa_id: str) -> bool:
    from services.shop_wa import BOT_NUMBERS
    own = {n.lstrip("+") for n in support_bot.OWN_NUMBERS | set(BOT_NUMBERS)} | {"77004280280"}
    return str(wa_id or "").lstrip("+") in own


def _chat(wa_id: str) -> support_bot.Chat:
    return support_bot._chat(f"cloud:{wa_id}")


async def notify_owner(client: httpx.AsyncClient, wa_id: str, chat: support_bot.Chat) -> None:
    from services.news_agent import approval_chat, bot_token, owner_send
    if not bot_token() or not approval_chat():
        return
    history = "\n".join(f"{'👤' if t['role'] == 'user' else '🤖'} {html.escape(str(t['content'])[:300])}" for t in chat.turns[-6:])
    text = (f"💬 <b>WhatsApp DAM ALEM 2.0 (официальный номер): нужен оператор</b>\n\n+{html.escape(wa_id)}\n\n{history}\n\n"
            "Ответьте человеку в WhatsApp Manager номера +7 747 030 40 96 в течение суток.")
    try:
        await owner_send(client, "support", "sendMessage", {"text": text[:4000], "parse_mode": "HTML"})
    except Exception as exc:
        logger.warning("[CloudSupport] owner notify failed: %r", exc)


async def record_stop(db, inbound) -> bool:
    """Silent mode: a «Стоп»/«Старт» to the mailing is saved without any reply."""
    stop = pos_bonus.stop_word(inbound.text or "") if (inbound.message_type or "text") == "text" else None
    if stop is None or not inbound.wa_id or is_own_number(inbound.wa_id):
        return False
    await pos_bonus.set_opt_out(db, "+" + inbound.wa_id, stop)
    await db.commit()
    return True


async def handle(db, inbound, cloud: WhatsAppCloudClient, *, http: httpx.AsyncClient | None = None) -> str:
    """Answer one inbound message; returns what happened (for tests and logs)."""
    wa_id = inbound.wa_id
    if is_own_number(wa_id):
        return "ignored"   # another number of ours (the «Сортировка 24» bot): never answer, or two bots talk forever
    if (inbound.message_type or "text") != "text":
        await cloud.send_text(to_wa_id=wa_id, body=NOT_TEXT)
        return "not_text"
    body = (inbound.text or "").strip()
    stop = pos_bonus.stop_word(body)
    if stop is not None:
        await cloud.send_text(to_wa_id=wa_id, body=await pos_bonus.answer_stop(db, "+" + wa_id, stop))
        return "stop"
    if not body:
        return "ignored"
    chat = _chat(wa_id)
    now = time.time()
    chat.recent = [t for t in chat.recent if now - t < 3600]
    if len(chat.recent) >= support_bot.MAX_PER_HOUR:
        return "limited"
    chat.recent.append(now)
    chat.turns.append({"role": "user", "content": body[:2000]})
    own = http is None
    client = http or httpx.AsyncClient()
    try:
        reply, handoff = None, False
        try:
            reply = await support_bot.ask_ai(client, chat, await support_bot._modules(), await support_bot._directory(),
                                             await support_bot._menu(), await support_bot.account_note("+" + wa_id))
        except Exception as exc:
            logger.warning("[CloudSupport] AI failed: %r", exc)
        if reply is None:
            reply, handoff = support_bot.fallback_reply(body)
        if support_bot.HANDOFF_TAG in reply:
            handoff, reply = True, reply.replace(support_bot.HANDOFF_TAG, "").strip()
        reply = (reply or "Передал ваш вопрос оператору — он скоро ответит здесь.").replace(
            "Наш номер — поддержка портала", "Этот номер — DAM ALEM 2.0")
        chat.turns.append({"role": "assistant", "content": reply})
        await cloud.send_text(to_wa_id=wa_id, body=reply)
        if handoff and now - chat.handed_off_at > 1800:
            chat.handed_off_at = now
            await notify_owner(client, wa_id, chat)
        return "handed_off" if handoff else "replied"
    finally:
        if own:
            await client.aclose()
