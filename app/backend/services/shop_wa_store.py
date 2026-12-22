"""What the shop bots must remember across restarts: which WhatsApp messages the bot itself sent, and in
which chats a person from the shop answered (the bot stays silent there), and when a quiet customer was last
asked whether he chose. Without this a restart would
forget a muted chat and the bot could cut into a conversation a manager is having."""

from __future__ import annotations

import time

from sqlalchemy import text

TABLES = (
    "CREATE TABLE IF NOT EXISTS shop_wa_sent (message_id VARCHAR(200) PRIMARY KEY, slug VARCHAR(80) NOT NULL, "
    "sent_at DOUBLE PRECISION NOT NULL)",
    "CREATE TABLE IF NOT EXISTS shop_wa_mutes (slug VARCHAR(80) NOT NULL, chat_id VARCHAR(120) NOT NULL, "
    "until_ts DOUBLE PRECISION NOT NULL, PRIMARY KEY (slug, chat_id))",
    "CREATE TABLE IF NOT EXISTS shop_wa_nudges (slug VARCHAR(80) NOT NULL, chat_id VARCHAR(120) NOT NULL, "
    "nudged_ts DOUBLE PRECISION NOT NULL, PRIMARY KEY (slug, chat_id))",
)
_ready = False


async def _db():
    from core.database import db_manager
    return db_manager.async_session_maker()


async def _ensure(db) -> None:
    global _ready
    if not _ready:
        for ddl in TABLES:
            await db.execute(text(ddl))
        await db.commit()
        _ready = True


async def mark_sent(slug: str, message_id: str) -> None:
    async with await _db() as db:
        await _ensure(db)
        await db.execute(text("INSERT INTO shop_wa_sent (message_id, slug, sent_at) VALUES (:m, :s, :t) "
                              "ON CONFLICT (message_id) DO NOTHING"), {"m": message_id, "s": slug, "t": time.time()})
        await db.execute(text("DELETE FROM shop_wa_sent WHERE sent_at < :old"), {"old": time.time() - 3 * 86400})
        await db.commit()


async def sent_ids(slug: str, ids: list[str]) -> set[str]:
    if not ids:
        return set()
    async with await _db() as db:
        await _ensure(db)
        rows = await db.execute(text("SELECT message_id FROM shop_wa_sent WHERE slug = :s"), {"s": slug})
        return {r[0] for r in rows} & set(ids)


async def mute(slug: str, chat_id: str, until: float) -> None:
    async with await _db() as db:
        await _ensure(db)
        await db.execute(text("INSERT INTO shop_wa_mutes (slug, chat_id, until_ts) VALUES (:s, :c, :u) "
                              "ON CONFLICT (slug, chat_id) DO UPDATE SET until_ts = excluded.until_ts"),
                         {"s": slug, "c": chat_id, "u": until})
        await db.commit()


async def muted_until(slug: str, chat_id: str) -> float:
    async with await _db() as db:
        await _ensure(db)
        value = await db.scalar(text("SELECT until_ts FROM shop_wa_mutes WHERE slug = :s AND chat_id = :c"),
                                {"s": slug, "c": chat_id})
        return float(value or 0)


async def mark_nudged(slug: str, chat_id: str, at: float) -> None:
    async with await _db() as db:
        await _ensure(db)
        await db.execute(text("INSERT INTO shop_wa_nudges (slug, chat_id, nudged_ts) VALUES (:s, :c, :t) "
                              "ON CONFLICT (slug, chat_id) DO UPDATE SET nudged_ts = excluded.nudged_ts"),
                         {"s": slug, "c": chat_id, "t": at})
        await db.commit()


async def nudged_at(slug: str, chat_id: str) -> float:
    async with await _db() as db:
        await _ensure(db)
        value = await db.scalar(text("SELECT nudged_ts FROM shop_wa_nudges WHERE slug = :s AND chat_id = :c"),
                                {"s": slug, "c": chat_id})
        return float(value or 0)
