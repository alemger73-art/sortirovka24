"""Кабинет владельца на карте Сортировки: a business owner claims his place, the portal owner approves,
and from then on he keeps the card himself — hours, phone, description, features, a promotion, photos —
and answers reviews.

Claims and replies live in tables of their own; the directory table is changed only through its service.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException
from sqlalchemy import text

STATUSES = ("pending", "approved", "rejected")
_ready: set[int] = set()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


async def ensure_tables(db) -> None:
    key = id(getattr(db, "bind", None))
    if key in _ready:
        return
    try:
        await _create(db)
    except Exception:
        await db.rollback()
        await _create(db)
    _ready.add(key)


async def _create(db) -> None:
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    pk = "SERIAL PRIMARY KEY" if getattr(dialect, "name", "") == "postgresql" else "INTEGER PRIMARY KEY AUTOINCREMENT"
    for stmt in (
        f"CREATE TABLE IF NOT EXISTS directory_owners (id {pk}, entry_id INTEGER NOT NULL, user_id VARCHAR(64) NOT NULL, "
        "name VARCHAR(60), phone VARCHAR(32), note VARCHAR(300), status VARCHAR(10) DEFAULT 'pending', created_at VARCHAR(32), decided_at VARCHAR(32))",
        "CREATE UNIQUE INDEX IF NOT EXISTS directory_owners_once ON directory_owners (entry_id, user_id)",
        "CREATE TABLE IF NOT EXISTS directory_review_replies (review_id INTEGER PRIMARY KEY, body TEXT NOT NULL, created_at VARCHAR(32))",
    ):
        await db.execute(text(stmt))
    await db.commit()


async def claim(db, user: Any, entry_id: int, note: str) -> dict:
    await ensure_tables(db)
    if not getattr(user, "phone_verified_at", None):
        raise HTTPException(403, "Подтвердите телефон в кабинете — так мы сможем связаться с вами")
    place = (await db.execute(text("SELECT entry_name, is_published FROM directory_entries WHERE id = :e"), {"e": entry_id})).first()
    if not place or not place[1]:
        raise HTTPException(404, "Такого места нет на карте")
    current = (await db.execute(text("SELECT status FROM directory_owners WHERE entry_id = :e AND user_id = :u"),
                                {"e": entry_id, "u": str(user.id)})).scalar()
    if current in ("pending", "approved"):
        return {"place": place[0], "status": current}
    params = {"e": entry_id, "u": str(user.id), "n": (getattr(user, "name", "") or "")[:60], "p": getattr(user, "phone", "") or "",
              "note": " ".join((note or "").split())[:300], "t": now_iso()}
    if current == "rejected":
        await db.execute(text("UPDATE directory_owners SET status = 'pending', note = :note, created_at = :t, decided_at = NULL "
                              "WHERE entry_id = :e AND user_id = :u"), params)
    else:
        await db.execute(text("INSERT INTO directory_owners (entry_id, user_id, name, phone, note, status, created_at) "
                              "VALUES (:e, :u, :n, :p, :note, 'pending', :t)"), params)
    await db.commit()
    return {"place": place[0], "status": "pending", "name": params["n"], "phone": params["p"], "note": params["note"]}


async def mine(db, user: Any) -> dict[str, str]:
    await ensure_tables(db)
    rows = (await db.execute(text("SELECT entry_id, status FROM directory_owners WHERE user_id = :u"), {"u": str(user.id)})).all()
    return {str(e): s for e, s in rows}


async def require_owner(db, user: Any, entry_id: int) -> None:
    await ensure_tables(db)
    ok = (await db.execute(text("SELECT 1 FROM directory_owners WHERE entry_id = :e AND user_id = :u AND status = 'approved'"),
                           {"e": entry_id, "u": str(user.id)})).first()
    if not ok:
        raise HTTPException(403, "Управлять карточкой может только подтверждённый владелец")


async def admin_list(db, status: str) -> list[dict]:
    await ensure_tables(db)
    if status not in STATUSES:
        raise HTTPException(400, "Статус: pending, approved или rejected")
    rows = (await db.execute(text(
        "SELECT o.id, o.entry_id, d.entry_name, o.name, o.phone, o.note, o.status, o.created_at FROM directory_owners o "
        "LEFT JOIN directory_entries d ON d.id = o.entry_id WHERE o.status = :s ORDER BY o.created_at DESC LIMIT 200"), {"s": status})).all()
    return [{"id": i, "entry_id": e, "place": n or "—", "name": nm or "", "phone": ph or "", "note": note or "", "status": st, "at": at}
            for i, e, n, nm, ph, note, st, at in rows]


async def decide(db, claim_id: int, status: str) -> None:
    await ensure_tables(db)
    if status not in ("approved", "rejected"):
        raise HTTPException(400, "Можно подтвердить или отклонить")
    done = await db.execute(text("UPDATE directory_owners SET status = :s, decided_at = :t WHERE id = :i"),
                            {"s": status, "t": now_iso(), "i": claim_id})
    if not done.rowcount:
        raise HTTPException(404, "Заявка не найдена")
    await db.commit()


async def pending_count(db) -> int:
    await ensure_tables(db)
    return int((await db.execute(text("SELECT COUNT(*) FROM directory_owners WHERE status = 'pending'"))).scalar_one())


async def reply(db, user: Any, review_id: int, body: str) -> dict:
    await ensure_tables(db)
    row = (await db.execute(text("SELECT entry_id FROM directory_reviews WHERE id = :r"), {"r": review_id})).first()
    if not row:
        raise HTTPException(404, "Отзыв не найден")
    await require_owner(db, user, row[0])
    body = " ".join((body or "").split())[:1000]
    if len(body) < 2:
        await db.execute(text("DELETE FROM directory_review_replies WHERE review_id = :r"), {"r": review_id})
    else:
        changed = await db.execute(text("UPDATE directory_review_replies SET body = :b, created_at = :t WHERE review_id = :r"),
                                   {"b": body, "t": now_iso(), "r": review_id})
        if not changed.rowcount:
            await db.execute(text("INSERT INTO directory_review_replies (review_id, body, created_at) VALUES (:r, :b, :t)"),
                             {"r": review_id, "b": body, "t": now_iso()})
    await db.commit()
    return {"review_id": review_id, "reply": body if len(body) >= 2 else None}


async def replies(db, review_ids: list[int]) -> dict[int, str]:
    if not review_ids:
        return {}
    await ensure_tables(db)
    marks = ", ".join(f":r{i}" for i in range(len(review_ids)))
    rows = (await db.execute(text(f"SELECT review_id, body FROM directory_review_replies WHERE review_id IN ({marks})"),
                             {f"r{i}": r for i, r in enumerate(review_ids)})).all()
    return {int(r): b for r, b in rows}
