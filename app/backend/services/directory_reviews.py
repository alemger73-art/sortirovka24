"""Отзывы о местах на карте Сортировки: звёзды и пара слов от жителей.

A resident with a confirmed phone rates a published place once (a new rating replaces the old one). Every
review waits for the owner: only published reviews count in the stars, so a place can't be praised or
smeared overnight. The owner gets a Telegram note and approves or hides it in the admin directory.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import HTTPException
from sqlalchemy import text

from services.directory_owners import replies

logger = logging.getLogger(__name__)

STATUSES = ("pending", "published", "hidden")
MAX_TEXT = 1000
_ready: set[int] = set()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


async def ensure_tables(db) -> None:
    key = id(getattr(db, "bind", None))
    if key in _ready:
        return
    try:
        await _create_tables(db)
    except Exception:
        await db.rollback()  # two first requests at once: the other one created the table
        await _create_tables(db)
    _ready.add(key)


async def _create_tables(db) -> None:
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    pk = "SERIAL PRIMARY KEY" if getattr(dialect, "name", "") == "postgresql" else "INTEGER PRIMARY KEY AUTOINCREMENT"
    for stmt in (
        f"CREATE TABLE IF NOT EXISTS directory_reviews (id {pk}, entry_id INTEGER NOT NULL, user_id VARCHAR(64) NOT NULL, "
        "author VARCHAR(60), rating INTEGER NOT NULL, body TEXT, status VARCHAR(10) DEFAULT 'pending', "
        "created_at VARCHAR(32), updated_at VARCHAR(32))",
        "CREATE UNIQUE INDEX IF NOT EXISTS directory_reviews_once ON directory_reviews (entry_id, user_id)",
        "CREATE INDEX IF NOT EXISTS directory_reviews_entry ON directory_reviews (entry_id, status)",
    ):
        await db.execute(text(stmt))
    await db.commit()


def author_of(user: Any) -> str:
    """«Алия К.» — a first name and an initial; never a phone."""
    words = [w for w in (getattr(user, "name", "") or "").split() if w.isalpha()]
    if not words:
        return "Житель Сортировки"
    return f"{words[0][:30]} {words[1][0]}." if len(words) > 1 else words[0][:30]


async def summary(db) -> dict[int, dict[str, float]]:
    """Stars of every place: published reviews only."""
    await ensure_tables(db)
    rows = (await db.execute(text(
        "SELECT entry_id, AVG(rating), COUNT(*) FROM directory_reviews WHERE status = 'published' GROUP BY entry_id"))).all()
    return {int(e): {"rating": round(float(avg), 1), "count": int(n)} for e, avg, n in rows}


async def for_place(db, entry_id: int, user: Any = None) -> dict:
    await ensure_tables(db)
    rows = (await db.execute(text(
        "SELECT id, author, rating, body, updated_at FROM directory_reviews WHERE entry_id = :e AND status = 'published' "
        "ORDER BY updated_at DESC LIMIT 50"), {"e": entry_id})).all()
    answered = await replies(db, [r[0] for r in rows])
    items = [{"id": i, "author": a, "rating": r, "text": b or "", "at": at, "reply": answered.get(i)} for i, a, r, b, at in rows]
    mine = None
    if user is not None:
        own = (await db.execute(text("SELECT rating, body, status FROM directory_reviews WHERE entry_id = :e AND user_id = :u"),
                                {"e": entry_id, "u": str(user.id)})).first()
        if own:
            mine = {"rating": own[0], "text": own[1] or "", "status": own[2]}
    count = len(items)
    return {"rating": round(sum(i["rating"] for i in items) / count, 1) if count else None, "count": count,
            "items": items, "mine": mine}


async def submit(db, user: Any, entry_id: int, rating: int, body: str) -> dict:
    await ensure_tables(db)
    if not getattr(user, "phone_verified_at", None):
        raise HTTPException(403, "Подтвердите телефон в кабинете — отзывы пишут только жители с подтверждённым номером")
    if not 1 <= int(rating) <= 5:
        raise HTTPException(400, "Поставьте от 1 до 5 звёзд")
    body = " ".join((body or "").split())[:MAX_TEXT]
    place = (await db.execute(text("SELECT entry_name, is_published FROM directory_entries WHERE id = :e"), {"e": entry_id})).first()
    if not place or not place[1]:
        raise HTTPException(404, "Такого места нет на карте")
    stamp = now_iso()
    params = {"e": entry_id, "u": str(user.id), "a": author_of(user), "r": int(rating), "b": body, "t": stamp}
    updated = await db.execute(text(
        "UPDATE directory_reviews SET author = :a, rating = :r, body = :b, status = 'pending', updated_at = :t "
        "WHERE entry_id = :e AND user_id = :u"), params)
    if not updated.rowcount:
        await db.execute(text(
            "INSERT INTO directory_reviews (entry_id, user_id, author, rating, body, status, created_at, updated_at) "
            "VALUES (:e, :u, :a, :r, :b, 'pending', :t, :t)"), params)
    await db.commit()
    return {"place": place[0], "author": params["a"], "rating": params["r"], "text": body, "status": "pending"}


async def admin_list(db, status: str = "pending") -> list[dict]:
    await ensure_tables(db)
    if status not in STATUSES:
        raise HTTPException(400, "Статус: pending, published или hidden")
    rows = (await db.execute(text(
        "SELECT r.id, r.entry_id, d.entry_name, r.author, r.rating, r.body, r.status, r.updated_at "
        "FROM directory_reviews r LEFT JOIN directory_entries d ON d.id = r.entry_id "
        "WHERE r.status = :s ORDER BY r.updated_at DESC LIMIT 200"), {"s": status})).all()
    return [{"id": i, "entry_id": e, "place": n or "—", "author": a, "rating": r, "text": b or "", "status": s, "at": at}
            for i, e, n, a, r, b, s, at in rows]


async def set_status(db, review_id: int, status: str) -> None:
    await ensure_tables(db)
    if status not in ("published", "hidden"):
        raise HTTPException(400, "Можно опубликовать или скрыть")
    done = await db.execute(text("UPDATE directory_reviews SET status = :s WHERE id = :i"), {"s": status, "i": review_id})
    if not done.rowcount:
        raise HTTPException(404, "Отзыв не найден")
    await db.commit()


async def pending_count(db) -> int:
    await ensure_tables(db)
    return int((await db.execute(text("SELECT COUNT(*) FROM directory_reviews WHERE status = 'pending'"))).scalar_one())
