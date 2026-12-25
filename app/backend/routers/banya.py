"""Баня: the page's data, free hours of a day, a booking and its cancellation (see services/banya.py)."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from services import banya as svc
from services.account_session import resolve_account_user
from services.content_access import is_owner_admin
from utils.rate_limit import check_ip_rate_limit

router = APIRouter(prefix="/api/v1/banya", tags=["banya"])
Auth = Header(default=None, alias="Authorization")


class BookingBody(BaseModel):
    day: str
    start: int
    minutes: int
    people: int
    bonus: int = 0
    note: str = ""


async def _access(db, authorization):
    settings = await svc.get_settings(db)
    user = await resolve_account_user(db, authorization)
    owner = await is_owner_admin(db, authorization) or svc.is_tester(user, settings)
    if not settings["enabled"] and not owner:
        raise HTTPException(404, "Раздел скоро откроется")
    return user, owner, settings


@router.get("")
async def page(authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    user, owner, settings = await _access(db, authorization)
    public = {k: settings[k] for k in ("title", "address", "open", "close", "price_hour", "people_included", "extra_person_hour",
                                       "people_max", "min_hours", "max_hours", "cleaning_min", "prepay_percent", "hold_min",
                                       "bonus_percent", "free_cancel_hours", "included", "phone", "kaspi_phone", "kaspi_name")}
    mine = None
    if user:
        mine = {"bookings": await svc.own_bookings(db, str(user.id)), "bonus": await svc.bonus_balance(db, user)}
    today = svc.now().date().isoformat()
    owner_day = [svc._view(r, settings) | {"phone": r.phone} for r in await svc.schedule(db, today)] if owner else None
    return {"settings": public, "owner_test": owner and not settings["enabled"], "owner": owner, "signed_in": bool(user),
            "mine": mine, "today": today, "owner_day": owner_day}


@router.get("/day/{day}")
async def day(day: str, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    await _access(db, authorization)
    try:
        return await svc.day_grid(db, day)
    except ValueError:
        raise HTTPException(400, "Неверная дата") from None


@router.get("/quote")
async def quote(people: int, minutes: int, bonus: int = 0, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    user, _, settings = await _access(db, authorization)
    q = await svc.quote(db, settings, max(1, people), max(30, minutes), bonus, user)
    return {"total": q.total, "bonus": q.bonus, "to_pay": q.to_pay, "prepay": q.prepay, "bonus_cap": svc.bonus_cap(settings, q.total)}


@router.post("/bookings")
async def book(body: BookingBody, request: Request, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    check_ip_rate_limit(request, key_prefix="banya_book", window_seconds=3600, max_hits=10)
    user, _, _ = await _access(db, authorization)
    if not user:
        raise HTTPException(401, "Войдите в аккаунт, чтобы забронировать")
    try:
        made = await svc.create_booking(db, user, day=body.day, start=body.start, minutes=body.minutes, people=body.people,
                                        bonus=body.bonus, note=body.note)
    except svc.BanyaError as exc:
        raise HTTPException(400, str(exc)) from None
    await svc.notify_new(db, made["id"])
    return made


@router.post("/bookings/{booking_id}/cancel")
async def cancel(booking_id: int, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    user, _, _ = await _access(db, authorization)
    if not user:
        raise HTTPException(401, "Войдите в аккаунт")
    try:
        return await svc.cancel_by_client(db, str(user.id), booking_id)
    except svc.BanyaError as exc:
        raise HTTPException(400, str(exc)) from None


async def _admin(authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    if not await is_owner_admin(db, authorization):
        raise HTTPException(403, "Доступ только для администратора")


@router.put("/admin/settings", dependencies=[Depends(_admin)])
async def admin_settings(body: dict, db: AsyncSession = Depends(get_db)):
    return await svc.save_settings(db, body)


@router.get("/admin/schedule/{day}", dependencies=[Depends(_admin)])
async def admin_schedule(day: str, db: AsyncSession = Depends(get_db)):
    settings = await svc.get_settings(db)
    return [svc._view(r, settings) | {"phone": r.phone} for r in await svc.schedule(db, day)]
