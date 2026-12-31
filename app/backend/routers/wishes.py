"""«Карта желаний 2027» of a resident (see services/wishes.py)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from services import wishes as svc
from services.account_session import resolve_account_user

router = APIRouter(prefix="/api/v1/wishes", tags=["wishes"])
Auth = Header(default=None, alias="Authorization")


class MapBody(BaseModel):
    name: str = ""
    theme: str = ""
    wishes: list[dict[str, Any]] = []


class MarkBody(BaseModel):
    done: bool


async def resident(preview: str = "", authorization: str | None = Auth, db: AsyncSession = Depends(get_db)) -> str:
    """The signed-in resident, once the section is open to them."""
    if not await svc.allowed(db, preview):
        raise HTTPException(403, svc.CLOSED)
    user = await resolve_account_user(db, authorization)
    if not user:
        raise HTTPException(401, "Войдите в аккаунт по номеру телефона")
    return str(user.id)


async def _answer(action):
    try:
        return await action
    except svc.WishError as exc:
        raise HTTPException(400, str(exc)) from None


@router.get("")
async def view(preview: str = "", authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    if not await svc.allowed(db, preview):
        return {"open": False, "map": None}
    user = await resolve_account_user(db, authorization)
    return {"open": True, "map": await svc.get_map(db, str(user.id)) if user else None}


@router.put("")
async def save(body: MapBody, user_id: str = Depends(resident), db: AsyncSession = Depends(get_db)):
    return await _answer(svc.save_map(db, user_id, body.model_dump()))


@router.post("/{wish_id}")
async def mark(wish_id: str, body: MarkBody, user_id: str = Depends(resident), db: AsyncSession = Depends(get_db)):
    return await _answer(svc.mark(db, user_id, wish_id, body.done))


@router.delete("")
async def delete(user_id: str = Depends(resident), db: AsyncSession = Depends(get_db)):
    await svc.delete_map(db, user_id)
    return {"ok": True}
