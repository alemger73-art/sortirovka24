"""Фото мест на карте Сортировки: снимки вывесок с обхода района, от владельцев и жителей.

Photos live in the database (like the contest's), served at /api/v1/directory-photos/<key>.jpg. A photo from the
owner's field round is published at once; a photo from a resident waits for the owner (see `status`).
"""
from __future__ import annotations

import base64
import re
import secrets
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException
from sqlalchemy import text

MAX_BYTES = 3 * 1024 * 1024
KEY_RE = re.compile(r"^[0-9a-f]{16}$")
SITE = "https://www.sortirovka24.kz"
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
    for stmt in (
        "CREATE TABLE IF NOT EXISTS directory_photos (key VARCHAR(16) PRIMARY KEY, entry_id INTEGER, author VARCHAR(60), "
        "status VARCHAR(10) DEFAULT 'published', data TEXT NOT NULL, created_at VARCHAR(32))",
        "CREATE INDEX IF NOT EXISTS directory_photos_entry ON directory_photos (entry_id, status)",
    ):
        await db.execute(text(stmt))
    await db.commit()


def decode(data_url: str) -> bytes:
    match = re.match(r"^data:image/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$", str(data_url or "").strip())
    if not match:
        raise HTTPException(400, "Пришлите фото (JPG, PNG или WEBP)")
    raw = base64.b64decode(match.group(2), validate=True)
    if len(raw) > MAX_BYTES:
        raise HTTPException(400, "Фото слишком большое — до 3 МБ")
    if len(raw) < 1500:
        raise HTTPException(400, "Фото не читается — сделайте другое")
    return raw


def url_of(key: str) -> str:
    return f"{SITE}/api/v1/directory-photos/{key}.jpg"


async def save(db, data_url: str, entry_id: Optional[int], author: str, status: str = "published") -> str:
    raw = decode(data_url)
    await ensure_tables(db)
    key = secrets.token_hex(8)
    await db.execute(text("INSERT INTO directory_photos (key, entry_id, author, status, data, created_at) VALUES (:k, :e, :a, :s, :d, :t)"),
                     {"k": key, "e": entry_id, "a": author[:60], "s": status, "d": base64.b64encode(raw).decode(), "t": now_iso()})
    await db.commit()
    return key


async def raw_photo(db, key: str) -> Optional[bytes]:
    if not KEY_RE.match(key or ""):
        return None
    await ensure_tables(db)
    value = (await db.execute(text("SELECT data FROM directory_photos WHERE key = :k AND status = 'published'"), {"k": key})).scalar()
    return base64.b64decode(value) if value else None


async def of_place(db, entry_id: int) -> list[str]:
    await ensure_tables(db)
    keys = (await db.execute(text("SELECT key FROM directory_photos WHERE entry_id = :e AND status = 'published' ORDER BY created_at DESC LIMIT 20"),
                             {"e": entry_id})).scalars().all()
    return [url_of(k) for k in keys]
