"""«Обход района»: the owner (or his helper with the admin login) walks the district and adds every sign
from the phone — the GPS sets the point, a photo of the sign goes with it. Plus the public photo files."""
from datetime import datetime
from math import cos, radians
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.admin_guard import require_panel_admin
from core.database import get_db
from models.directory_entries import Directory_entries
from services import directory_extras as extras, directory_photos as photos
from services.account_session import resolve_account_user
from services.directory_reviews import author_of
from services.telegram import notify_new_directory_photo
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


class PhotoIn(BaseModel):
    photo: str


class StatusIn(BaseModel):
    status: str


class ExtrasIn(BaseModel):
    features: list[str] = Field(default_factory=list, max_length=12)
    promo_title: str = Field(default="", max_length=140)
    promo_until: str = Field(default="", max_length=10)


RESIDENT_PHOTOS_PER_DAY = 10


@router.post("/api/v1/directory-photos/place/{entry_id}", status_code=201)
async def add_resident_photo(entry_id: int, body: PhotoIn, authorization: Optional[str] = Header(default=None, alias="Authorization"),
                             db: AsyncSession = Depends(get_db)):
    """A resident's photo of a place: it appears after the owner checks it."""
    user = await resolve_account_user(db, authorization)
    if not user:
        raise HTTPException(401, "Войдите в аккаунт, чтобы добавить фото")
    if not getattr(user, "phone_verified_at", None):
        raise HTTPException(403, "Подтвердите телефон в кабинете — фото добавляют жители с подтверждённым номером")
    place = await db.get(Directory_entries, entry_id)
    if not place or not place.is_published:
        raise HTTPException(404, "Такого места нет на карте")
    author = f"{author_of(user)} #{user.id}"[:60]
    if await photos.resident_photos_today(db, author) >= RESIDENT_PHOTOS_PER_DAY:
        raise HTTPException(429, "На сегодня хватит фото — продолжите завтра")
    await photos.save(db, body.photo, entry_id, author, status="pending")
    try:
        await notify_new_directory_photo({"place": place.entry_name, "author": author_of(user)})
    except Exception:
        pass
    return {"status": "pending"}


@router.get("/api/v1/directory-photos/admin", dependencies=[Depends(_admin)])
async def admin_photos(status: str = "pending", db: AsyncSession = Depends(get_db)):
    return {"items": await photos.admin_list(db, status), "pending": await photos.pending_count(db)}


@router.post("/api/v1/directory-photos/admin/{key}/status", dependencies=[Depends(_admin)])
async def admin_photo_status(key: str, body: StatusIn, db: AsyncSession = Depends(get_db)):
    await photos.set_status(db, key, body.status)
    return {"ok": True}


@router.get("/api/v1/directory-extras")
async def public_extras(db: AsyncSession = Depends(get_db)):
    """Features and running promotions of every place, for the map filters."""
    return {"items": await extras.all_public(db), "features": extras.FEATURES}


@router.put("/api/v1/directory-extras/{entry_id}", dependencies=[Depends(_admin)])
async def save_extras(entry_id: int, body: ExtrasIn, db: AsyncSession = Depends(get_db)):
    return await extras.save(db, entry_id, body.features, body.promo_title, body.promo_until)
