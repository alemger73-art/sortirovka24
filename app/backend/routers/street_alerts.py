"""The street whose cut-offs a resident wants to hear about."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from services import street_alerts as svc
from services.account_session import resolve_account_user
from utils.rate_limit import check_keyed_rate_limit

router = APIRouter(prefix="/api/v1/street-alerts", tags=["street-alerts"])
Auth = Header(default=None, alias="Authorization")


class StreetBody(BaseModel):
    street: str = Field(min_length=2, max_length=80)


async def _user_id(authorization: str | None = Auth, db: AsyncSession = Depends(get_db)) -> str:
    user = await resolve_account_user(db, authorization)
    if not user:
        raise HTTPException(401, "Войдите в аккаунт")
    return str(user.id)


@router.get("/me")
async def mine(user_id: str = Depends(_user_id), db: AsyncSession = Depends(get_db)):
    street = await svc.street_of(db, user_id)
    return {"street": street, "suggested": street or await svc.suggested_street(db, user_id)}


@router.put("/me")
async def choose(body: StreetBody, user_id: str = Depends(_user_id), db: AsyncSession = Depends(get_db)):
    check_keyed_rate_limit(f"street-alerts:{user_id}", window_seconds=60, max_hits=20)
    try:
        return {"street": await svc.subscribe(db, user_id, body.street)}
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None


@router.delete("/me")
async def leave(user_id: str = Depends(_user_id), db: AsyncSession = Depends(get_db)):
    await svc.unsubscribe(db, user_id)
    return {"street": None}
