"""What a map app shows besides the address: «Доставка», «Kaspi QR», «Парковка»… and a current promotion.

One row per place in `directory_extras` (a table of its own: the directory table itself is not changed).
The owner sets them in the admin; the map filters by them and shows a promotion until its last day.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import text

FEATURES = {"delivery": "Доставка", "card": "Оплата картой", "kaspi": "Kaspi QR", "parking": "Парковка", "wifi": "Wi-Fi", "kids": "Детская комната"}
_ready: set[int] = set()


def today() -> str:
    return datetime.now(ZoneInfo("Asia/Almaty")).date().isoformat()


async def ensure_tables(db) -> None:
    key = id(getattr(db, "bind", None))
    if key in _ready:
        return
    stmt = ("CREATE TABLE IF NOT EXISTS directory_extras (entry_id INTEGER PRIMARY KEY, features TEXT, promo_title VARCHAR(140), "
            "promo_until VARCHAR(10), updated_at VARCHAR(32))")
    try:
        await db.execute(text(stmt)); await db.commit()
    except Exception:
        await db.rollback(); await db.execute(text(stmt)); await db.commit()
    _ready.add(key)


def _features(raw: Optional[str]) -> list[str]:
    try:
        return [f for f in json.loads(raw or "[]") if f in FEATURES]
    except (TypeError, ValueError):
        return []


async def all_public(db) -> dict[str, dict]:
    """Every place's features and its promotion if it is still running."""
    await ensure_tables(db)
    rows = (await db.execute(text("SELECT entry_id, features, promo_title, promo_until FROM directory_extras"))).all()
    day = today()
    out = {}
    for entry_id, features, title, until in rows:
        promo = {"title": title, "until": until} if title and (not until or until >= day) else None
        feats = _features(features)
        if feats or promo:
            out[str(entry_id)] = {"features": feats, "promo": promo}
    return out


async def save(db, entry_id: int, features: list[str], promo_title: str, promo_until: str) -> dict:
    await ensure_tables(db)
    unknown = [f for f in features if f not in FEATURES]
    if unknown:
        raise HTTPException(400, f"Неизвестная отметка: {', '.join(unknown)}")
    title = " ".join((promo_title or "").split())[:140]
    until = (promo_until or "").strip()
    if until and (len(until) != 10 or until < today()):
        raise HTTPException(400, "Дата окончания акции — сегодня или позже, в формате ГГГГ-ММ-ДД")
    exists = (await db.execute(text("SELECT 1 FROM directory_entries WHERE id = :e"), {"e": entry_id})).first()
    if not exists:
        raise HTTPException(404, "Нет такой организации")
    params = {"e": entry_id, "f": json.dumps(sorted(set(features))), "t": title or None, "u": until or None,
              "at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    changed = await db.execute(text("UPDATE directory_extras SET features = :f, promo_title = :t, promo_until = :u, updated_at = :at WHERE entry_id = :e"), params)
    if not changed.rowcount:
        await db.execute(text("INSERT INTO directory_extras (entry_id, features, promo_title, promo_until, updated_at) VALUES (:e, :f, :t, :u, :at)"), params)
    await db.commit()
    return {"features": sorted(set(features)), "promo": {"title": title, "until": until or None} if title else None}
