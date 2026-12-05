"""Product photos a partner uploads from the cabinet: kept in the database, served as JPEG, one size for every card."""
from __future__ import annotations

import base64
import io
import re
import secrets
from typing import Optional

from fastapi import HTTPException
from PIL import Image, ImageOps
from sqlalchemy import text

from services.partner_shop import now

MAX_BYTES = 8 * 1024 * 1024
SIDE = 1000                       # longest side after resizing: sharp on a phone, light on the page
KEY_RE = re.compile(r"^[a-f0-9]{16}$")
_ready: set[int] = set()


async def ensure_table(db) -> None:
    key = id(getattr(db, "bind", None))
    if key in _ready:
        return
    await db.execute(text("CREATE TABLE IF NOT EXISTS partner_shop_photos (key VARCHAR(16) PRIMARY KEY, shop VARCHAR(80) NOT NULL, "
                          "data TEXT NOT NULL, created_at VARCHAR(32) NOT NULL)"))
    await db.commit()
    _ready.add(key)


def url_of(key: str) -> str:
    return f"/api/v1/shops/photos/{key}.jpg"


def _jpeg(data_url: str) -> bytes:
    match = re.match(r"^data:image/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$", str(data_url or "").strip())
    if not match:
        raise HTTPException(400, "Пришлите фото (JPG, PNG или WEBP)")
    raw = base64.b64decode(match.group(2), validate=True)
    if len(raw) > MAX_BYTES:
        raise HTTPException(400, "Фото слишком большое — до 8 МБ")
    try:
        image = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    except Exception:
        raise HTTPException(400, "Фото не читается — попробуйте другое") from None
    image.thumbnail((SIDE, SIDE))
    out = io.BytesIO()
    image.save(out, "JPEG", quality=84, optimize=True)
    return out.getvalue()


async def save(db, shop: str, data_url: str) -> str:
    jpeg = _jpeg(data_url)
    await ensure_table(db)
    key = secrets.token_hex(8)
    await db.execute(text("INSERT INTO partner_shop_photos (key, shop, data, created_at) VALUES (:k, :s, :d, :t)"),
                     {"k": key, "s": shop, "d": base64.b64encode(jpeg).decode(), "t": now().isoformat()})
    await db.commit()
    return url_of(key)


async def raw(db, key: str) -> Optional[bytes]:
    if not KEY_RE.match(key or ""):
        return None
    await ensure_table(db)
    value = (await db.execute(text("SELECT data FROM partner_shop_photos WHERE key = :k"), {"k": key})).scalar()
    return base64.b64decode(value) if value else None
