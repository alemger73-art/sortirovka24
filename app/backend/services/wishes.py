"""«Карта желаний 2027»: a resident writes wishes, they become one magic picture to keep and share.

The map is private: only its owner sees it. A wish may be marked «сбылось» during the year.
Until the owner of the site opens the section it is seen only with the secret preview key.
Tables are created on first use (no migration), like the contest.
"""
from __future__ import annotations

import base64
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import text

KZ = timezone(timedelta(hours=5))
THEME_RE = re.compile(r"^(sky|tree|rails):[1-9]\d{0,5}$")   # the world of the picture and the seed that makes it unlike the others
ICON_RE = re.compile(r"^[a-z]{2,12}$")
MAX_WISHES = 9
PHOTO_RE = re.compile(r"^data:image/jpeg;base64,([A-Za-z0-9+/]+={0,2})$")
MAX_PHOTO = 120_000   # characters; the phone sends a small square cut from the photo, without its place and date
KEEP_PHOTO = "keep"   # the photo has not changed: do not send it again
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


def clean_photo(value: Any, old: Optional[str]) -> Optional[str]:
    """The owner's picture for a wish, kept inside the map: it has no address of its own."""
    if not value:
        return None
    if value == KEEP_PHOTO:
        return old
    found = PHOTO_RE.match(value) if isinstance(value, str) and len(value) <= MAX_PHOTO else None
    try:
        if found and base64.b64decode(found[1], validate=True).startswith(b"\xff\xd8\xff"):
            return value
    except ValueError:
        pass
    raise WishError("Фото не подошло, выберите другое")


def clean_wishes(raw: Any, old: list[dict]) -> list[dict]:
    """The wishes as sent; the «came true» marks stay with their wishes."""
    before = {w["id"]: w for w in old}
    wishes: list[dict] = []
    for item in (raw if isinstance(raw, list) else [])[:MAX_WISHES]:
        if not isinstance(item, dict):
            continue
        body = _clean(item.get("text"), 60)
        if len(body) < 2:
            raise WishError("Напишите желание словами")
        known, icon = str(item.get("id") or ""), str(item.get("icon") or "")
        fresh = not WISH_ID_RE.match(known) or any(w["id"] == known for w in wishes)
        wish_id = secrets.token_hex(4) if fresh else known
        was = before.get(wish_id, {})
        wishes.append({"id": wish_id, "icon": icon if ICON_RE.match(icon) else "star", "text": body, "photo": clean_photo(item.get("photo"), was.get("photo")), "done_at": was.get("done_at")})
    if not wishes:
        raise WishError("Напишите хотя бы одно желание")
    return wishes


async def get_map(db, user_id: str) -> Optional[dict]:
    row = (await db.execute(text("SELECT name, theme, wishes FROM wish_maps WHERE user_id = :u"), {"u": user_id})).first()
    return {"name": row.name or "", "theme": row.theme, "wishes": json.loads(row.wishes)} if row else None


async def save_map(db, user_id: str, body: dict) -> dict:
    old = await get_map(db, user_id)
    wishes = clean_wishes(body.get("wishes"), old["wishes"] if old else [])
    theme = str(body.get("theme") or "")
    theme = theme if THEME_RE.match(theme) else "sky:1"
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
