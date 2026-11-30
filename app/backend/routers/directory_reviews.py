"""Отзывы о местах на карте Сортировки (see services/directory_reviews.py)."""
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from core.admin_guard import require_panel_admin
from core.database import get_db
from services import directory_reviews as svc
from services.account_session import resolve_account_user
from services.telegram import notify_new_directory_review

router = APIRouter(prefix="/api/v1/directory-reviews", tags=["directory-reviews"])
Auth = Header(default=None, alias="Authorization")


class ReviewBody(BaseModel):
    rating: int = Field(ge=1, le=5)
    text: str = Field(default="", max_length=2000)


class StatusBody(BaseModel):
    status: str


def _admin(request: Request) -> None:
    require_panel_admin(request)


@router.get("/summary")
async def ratings(db: AsyncSession = Depends(get_db)):
    """Stars for every place on the map, in one request."""
    return {"items": {str(k): v for k, v in (await svc.summary(db)).items()}}


@router.get("/place/{entry_id}")
async def place_reviews(entry_id: int, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    return await svc.for_place(db, entry_id, await resolve_account_user(db, authorization))


@router.post("/place/{entry_id}")
async def write_review(entry_id: int, body: ReviewBody, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    user = await resolve_account_user(db, authorization)
    if not user:
        raise HTTPException(401, "Войдите в аккаунт, чтобы оставить отзыв")
    saved = await svc.submit(db, user, entry_id, body.rating, body.text)
    try:
        await notify_new_directory_review(saved)
    except Exception:  # the review is saved; a lost note is not worth a failed request
        pass
    return saved


@router.get("/admin", dependencies=[Depends(_admin)])
async def admin_reviews(status: str = "pending", db: AsyncSession = Depends(get_db)):
    return {"items": await svc.admin_list(db, status), "pending": await svc.pending_count(db)}


@router.post("/admin/{review_id}/status", dependencies=[Depends(_admin)])
async def admin_review_status(review_id: int, body: StatusBody, db: AsyncSession = Depends(get_db)):
    await svc.set_status(db, review_id, body.status)
    return {"ok": True}
