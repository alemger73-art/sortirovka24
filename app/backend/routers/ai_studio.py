"""Private drafts and a public catalogue. Preview mode cannot charge or generate."""
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from dependencies.auth import get_current_user, get_admin_user
from models.ai_studio import AIStudioDraft
from models.auth import User
from schemas.auth import UserResponse
from services.ai_studio import DraftInput, MAX_DRAFTS, catalogue, validate_draft
from services.ai_studio_providers import provider_configuration

router = APIRouter(prefix="/api/v1/ai-studio", tags=["AI Studio"])


def serialize(row: AIStudioDraft) -> dict:
    return {
        "id": row.id,
        "service_id": row.service_id,
        "style_id": row.style_id,
        "description": row.description,
        "reference_present": row.reference_present,
        "price_kzt": row.price_kzt,
        "status": "draft",
        "created_at": row.created_at.isoformat(),
    }


@router.get("/catalog")
async def get_catalog():
    return catalogue()


@router.post("/quote")
async def quote(data: DraftInput):
    try:
        service = validate_draft(data)
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    return {"price_kzt": service.price_kzt, "currency": "KZT", "mode": "preview",
            "payment_available": False, "generation_available": False}


@router.get("/drafts")
async def get_drafts(user: UserResponse = Depends(get_current_user),
                     db: AsyncSession = Depends(get_db)):
    rows = await db.scalars(select(AIStudioDraft).where(
        AIStudioDraft.user_id == user.id).order_by(AIStudioDraft.created_at.desc()).limit(MAX_DRAFTS))
    return [serialize(row) for row in rows]


@router.post("/drafts", status_code=201)
async def create_draft(data: DraftInput, user: UserResponse = Depends(get_current_user),
                       db: AsyncSession = Depends(get_db)):
    try:
        service = validate_draft(data)
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    # Lock the owning resident row so concurrent requests cannot bypass the cap.
    resident = await db.scalar(select(User).where(User.id == user.id).with_for_update())
    if resident is None:
        raise HTTPException(403, "resident_account_required")
    count = await db.scalar(select(func.count()).select_from(AIStudioDraft).where(
        AIStudioDraft.user_id == user.id))
    if int(count or 0) >= MAX_DRAFTS:
        raise HTTPException(409, "draft_limit_reached")
    row = AIStudioDraft(id=str(uuid4()), user_id=user.id, service_id=service.id,
                        style_id=data.style_id, description=data.description,
                        reference_present=data.reference_present, price_kzt=service.price_kzt)
    db.add(row)
    await db.flush()
    await db.refresh(row)
    result = serialize(row)
    await db.commit()
    return result


@router.delete("/drafts/{draft_id}")
async def delete_draft(draft_id: str, user: UserResponse = Depends(get_current_user),
                       db: AsyncSession = Depends(get_db)):
    row = await db.scalar(select(AIStudioDraft).where(
        AIStudioDraft.id == draft_id, AIStudioDraft.user_id == user.id))
    if row is None:
        raise HTTPException(404, "draft_not_found")
    await db.delete(row)
    await db.commit()
    return {"deleted": True}


@router.get("/admin/status")
async def admin_status(_admin: UserResponse = Depends(get_admin_user),
                       db: AsyncSession = Depends(get_db)):
    count = await db.scalar(select(func.count()).select_from(AIStudioDraft))
    return {"mode": "preview", "drafts": int(count or 0),
            "payments_enabled": False, "generation_enabled": False,
            "total_charged_kzt": 0, "providers": provider_configuration()}
