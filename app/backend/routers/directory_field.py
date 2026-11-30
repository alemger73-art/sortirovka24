"""«Обход района»: the owner (or his helper with the admin login) walks the district and adds every sign
from the phone — the GPS sets the point, a photo of the sign goes with it. Plus the public photo files."""
from datetime import datetime
from math import cos, radians
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.admin_guard import require_panel_admin
from core.database import get_db
from models.directory_entries import Directory_entries
from services import directory_photos as photos
from services.directory_entries import Directory_entriesService

router = APIRouter(tags=["directory-field"])
NEARBY_METERS = 60
SOURCE = "https://www.sortirovka24.kz/map"   # the place was checked on the spot by the portal itself


def _admin(request: Request) -> None:
    require_panel_admin(request)


class FieldPlace(BaseModel):
    entry_name: str = Field(min_length=2, max_length=200)
    category: str = Field(min_length=2, max_length=200)
    latitude: float = Field(ge=49.5, le=50.3)      # Karaganda and around: a wrong GPS fix is refused
    longitude: float = Field(ge=72.6, le=73.7)
    phone: Optional[str] = Field(default=None, max_length=40)
    address: Optional[str] = Field(default=None, max_length=300)
    opening_hours: Optional[str] = Field(default=None, max_length=300)
    description: Optional[str] = Field(default=None, max_length=1000)
    photo: Optional[str] = None                     # data:image/jpeg;base64,…
    publish: bool = True


def _clean(value: Optional[str]) -> Optional[str]:
    value = " ".join((value or "").split())
    return value or None


@router.get("/api/v1/directory-field/nearby", dependencies=[Depends(_admin)])
async def nearby(lat: float, lon: float, db: AsyncSession = Depends(get_db)):
    """Places already within ~60 m — so the same shop is not added twice."""
    d_lat, d_lon = NEARBY_METERS / 111_000, NEARBY_METERS / (111_000 * cos(radians(lat)))
    rows = (await db.execute(select(Directory_entries).where(
        Directory_entries.latitude.between(lat - d_lat, lat + d_lat), Directory_entries.longitude.between(lon - d_lon, lon + d_lon)))).scalars().all()
    return {"items": [{"id": r.id, "entry_name": r.entry_name, "category": r.category, "is_published": bool(r.is_published)} for r in rows]}


@router.post("/api/v1/directory-field/places", status_code=201, dependencies=[Depends(_admin)])
async def add_from_the_street(body: FieldPlace, db: AsyncSession = Depends(get_db)):
    if body.photo:
        photos.decode(body.photo)                   # a broken photo stops the save before anything is written
    today = datetime.now(ZoneInfo("Asia/Almaty")).date().isoformat()
    created = await Directory_entriesService(db, include_drafts=True).create({
        "entry_name": _clean(body.entry_name), "category": _clean(body.category), "latitude": round(body.latitude, 6),
        "longitude": round(body.longitude, 6), "phone": _clean(body.phone), "address": _clean(body.address),
        "opening_hours": _clean(body.opening_hours), "description": _clean(body.description),
        "source_url": SOURCE, "verified_at": today, "is_published": body.publish, "suggested_by": "field",
    })
    if body.photo:
        photo_key = await photos.save(db, body.photo, created.id, "Обход района")
        created = await Directory_entriesService(db, include_drafts=True).update(created.id, {"photo_url": photos.url_of(photo_key)})
    return {"id": created.id, "entry_name": created.entry_name, "is_published": created.is_published, "photo_url": created.photo_url}


@router.get("/api/v1/directory-photos/{key}.jpg")
async def photo_file(key: str, db: AsyncSession = Depends(get_db)):
    raw = await photos.raw_photo(db, key)
    if not raw:
        raise HTTPException(404, "Фото не найдено")
    kind = "image/png" if raw[:4] == b"\x89PNG" else "image/webp" if raw[8:12] == b"WEBP" else "image/jpeg"
    return Response(raw, media_type=kind, headers={"Cache-Control": "public, max-age=31536000, immutable"})


@router.get("/api/v1/directory-photos/place/{entry_id}")
async def place_photos(entry_id: int, db: AsyncSession = Depends(get_db)):
    return {"items": await photos.of_place(db, entry_id)}
