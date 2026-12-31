"""«Карта желаний 2027»: a resident picks wishes, they become one big picture to keep and share.

The map is private: only its owner sees it. A wish may be marked «сбылось» during the year.
Until the owner of the site opens the section it is seen only with the secret preview key.
Tables are created on first use (no migration), like the contest.
"""
from __future__ import annotations

import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import text

KZ = timezone(timedelta(hours=5))
KINDS = ("home", "car", "travel", "family", "health", "love", "baby", "work", "money", "study", "sport", "repair", "pet", "hobby", "sea", "own")
THEMES = ("rails", "city", "snow")
MAX_WISHES = 9
WISH_ID_RE = re.compile(r"^[a-f0-9]{8}$")
CLOSED = "Карта желаний скоро откроется"


class WishError(ValueError):
    """Shown to the resident as is."""


def now_iso() -> str:
    return datetime.now(KZ).isoformat(timespec="seconds")


async def ensure_tables(db) -> None:
    await db.execute(text("CREATE TABLE IF NOT EXISTS wish_maps (user_id VARCHAR(64) PRIMARY KEY, name VARCHAR(40), theme VARCHAR(16), "
                          "wishes TEXT NOT NULL, created_at VARCHAR(32), updated_at VARCHAR(32))"))
    await db.execute(text("CREATE TABLE IF NOT EXISTS wish_settings (id INTEGER PRIMARY KEY, data TEXT NOT NULL)"))
    await db.commit()


async def get_settings(db) -> dict:
    """{"open": bool, "preview": secret key for a look before the opening}."""
    await ensure_tables(db)
    query = text("SELECT data FROM wish_settings WHERE id = 1")
    data = (await db.execute(query)).scalar()
    if not data:
        await db.execute(text("INSERT INTO wish_settings (id, data) VALUES (1, :d) ON CONFLICT DO NOTHING"),
                         {"d": json.dumps({"open": False, "preview": secrets.token_hex(8)})})
        await db.commit()
        data = (await db.execute(query)).scalar()
    return json.loads(data)


async def set_open(db, is_open: bool) -> dict:
    settings = {**(await get_settings(db)), "open": bool(is_open)}
    await db.execute(text("UPDATE wish_settings SET data = :d WHERE id = 1"), {"d": json.dumps(settings)})
    await db.commit()
    return settings


async def allowed(db, preview: str = "") -> bool:
    settings = await get_settings(db)
    return settings["open"] or secrets.compare_digest(str(preview).encode(), settings["preview"].encode())


def _clean(value: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def clean_wishes(raw: Any, old: list[dict]) -> list[dict]:
    """The wishes as sent; the «came true» marks stay with their wishes."""
    done = {w["id"]: w.get("done_at") for w in old}
    wishes: list[dict] = []
    for item in (raw if isinstance(raw, list) else [])[:MAX_WISHES]:
        if not isinstance(item, dict) or item.get("kind") not in KINDS:
            continue
        body = _clean(item.get("text"), 48)
        if len(body) < 2:
            raise WishError("Напишите желание словами")
        known = str(item.get("id") or "")
        fresh = not WISH_ID_RE.match(known) or any(w["id"] == known for w in wishes)
        wish_id = secrets.token_hex(4) if fresh else known
        wishes.append({"id": wish_id, "kind": item["kind"], "text": body, "done_at": done.get(wish_id)})
    if not wishes:
        raise WishError("Выберите хотя бы одно желание")
    return wishes


async def get_map(db, user_id: str) -> Optional[dict]:
    row = (await db.execute(text("SELECT name, theme, wishes FROM wish_maps WHERE user_id = :u"), {"u": user_id})).first()
    return {"name": row.name or "", "theme": row.theme, "wishes": json.loads(row.wishes)} if row else None


async def save_map(db, user_id: str, body: dict) -> dict:
    old = await get_map(db, user_id)
    wishes = clean_wishes(body.get("wishes"), old["wishes"] if old else [])
    theme = body.get("theme") if body.get("theme") in THEMES else THEMES[0]
    await db.execute(text(
        "INSERT INTO wish_maps (user_id, name, theme, wishes, created_at, updated_at) VALUES (:u, :n, :t, :w, :d, :d) "
        "ON CONFLICT (user_id) DO UPDATE SET name = excluded.name, theme = excluded.theme, wishes = excluded.wishes, updated_at = excluded.updated_at"),
        {"u": user_id, "n": _clean(body.get("name"), 24), "t": theme, "w": json.dumps(wishes, ensure_ascii=False), "d": now_iso()})
    await db.commit()
    return await get_map(db, user_id)


async def mark(db, user_id: str, wish_id: str, done: bool) -> dict:
    found = await get_map(db, user_id)
    wish = next((w for w in found["wishes"] if w["id"] == wish_id), None) if found else None
    if not wish:
        raise WishError("Желание не найдено — обновите страницу")
    wish["done_at"] = now_iso() if done else None
    await db.execute(text("UPDATE wish_maps SET wishes = :w, updated_at = :d WHERE user_id = :u"),
                     {"u": user_id, "w": json.dumps(found["wishes"], ensure_ascii=False), "d": now_iso()})
    await db.commit()
    return found


async def delete_map(db, user_id: str) -> None:
    await db.execute(text("DELETE FROM wish_maps WHERE user_id = :u"), {"u": user_id})
    await db.commit()
