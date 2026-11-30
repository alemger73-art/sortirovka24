"""Кабинет владельца на карте Сортировки (see services/directory_owners.py)."""
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from core.admin_guard import require_panel_admin
from core.database import get_db
from services import directory_extras as extras, directory_owners as svc, directory_photos as photos
from services.account_session import resolve_account_user
from services.directory_entries import Directory_entriesService
from services.telegram import notify_directory_owner_change, notify_new_directory_owner

router = APIRouter(prefix="/api/v1/directory-owners", tags=["directory-owners"])
Auth = Header(default=None, alias="Authorization")


class ClaimIn(BaseModel):
    note: str = Field(default="", max_length=300)


class StatusIn(BaseModel):
    status: str


class CardIn(BaseModel):
    phone: Optional[str] = Field(default=None, max_length=40)
    whatsapp: Optional[str] = Field(default=None, max_length=40)
    opening_hours: Optional[str] = Field(default=None, max_length=300)
    description: Optional[str] = Field(default=None, max_length=1000)
    website: Optional[str] = Field(default=None, max_length=300)
    features: list[str] = Field(default_factory=list, max_length=12)
    promo_title: str = Field(default="", max_length=140)
    promo_until: str = Field(default="", max_length=10)


class PhotoIn(BaseModel):
    photo: str


class ReplyIn(BaseModel):
    text: str = Field(default="", max_length=2000)


def _admin(request: Request) -> None:
    require_panel_admin(request)


async def _user(db, authorization):
    user = await resolve_account_user(db, authorization)
    if not user:
        raise HTTPException(401, "Войдите в аккаунт")
    return user


def _clean(value: Optional[str]) -> Optional[str]:
    value = " ".join((value or "").split())
    return value or None


@router.post("/claim/{entry_id}")
async def claim_place(entry_id: int, body: ClaimIn, authorization: Optional[str] = Auth, db: AsyncSession = Depends(get_db)):
    user = await _user(db, authorization)
    result = await svc.claim(db, user, entry_id, body.note)
    if result.get("note") is not None:   # a new request, not a repeat
        try:
            await notify_new_directory_owner(result)
        except Exception:
            pass
    return {"status": result["status"]}


@router.get("/mine")
async def my_places(authorization: Optional[str] = Auth, db: AsyncSession = Depends(get_db)):
    return {"items": await svc.mine(db, await _user(db, authorization))}


@router.put("/place/{entry_id}")
async def update_card(entry_id: int, body: CardIn, authorization: Optional[str] = Auth, db: AsyncSession = Depends(get_db)):
    """The owner keeps his card: contacts and hours go live at once; the portal owner gets a note about it."""
    user = await _user(db, authorization)
    await svc.require_owner(db, user, entry_id)
    service = Directory_entriesService(db, include_drafts=True)
    place = await service.update(entry_id, {"phone": _clean(body.phone), "whatsapp": _clean(body.whatsapp),
                                            "opening_hours": _clean(body.opening_hours), "description": _clean(body.description),
                                            "website": _clean(body.website)})
    if not place:
        raise HTTPException(404, "Такого места нет")
    saved = await extras.save(db, entry_id, body.features, body.promo_title, body.promo_until)
    try:
        await notify_directory_owner_change({"place": place.entry_name, "name": getattr(user, "name", "") or ""})
    except Exception:
        pass
    return {"id": place.id, "phone": place.phone, "opening_hours": place.opening_hours, **saved}


@router.post("/place/{entry_id}/photo", status_code=201)
async def owner_photo(entry_id: int, body: PhotoIn, authorization: Optional[str] = Auth, db: AsyncSession = Depends(get_db)):
    user = await _user(db, authorization)
    await svc.require_owner(db, user, entry_id)
    key = await photos.save(db, body.photo, entry_id, "Владелец", status="published")
    return {"url": photos.url_of(key)}


@router.post("/reply/{review_id}")
async def reply_to_review(review_id: int, body: ReplyIn, authorization: Optional[str] = Auth, db: AsyncSession = Depends(get_db)):
    return await svc.reply(db, await _user(db, authorization), review_id, body.text)


@router.get("/admin", dependencies=[Depends(_admin)])
async def admin_claims(status: str = "pending", db: AsyncSession = Depends(get_db)):
    return {"items": await svc.admin_list(db, status), "pending": await svc.pending_count(db)}


@router.post("/admin/{claim_id}/status", dependencies=[Depends(_admin)])
async def admin_decide(claim_id: int, body: StatusIn, db: AsyncSession = Depends(get_db)):
    await svc.decide(db, claim_id, body.status)
    return {"ok": True}
