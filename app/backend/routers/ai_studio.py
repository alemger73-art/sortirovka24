"""ИИ-студия: catalogue, credits, top-ups, photo uploads, orders and the owner's settings (see services/ai_studio.py)."""
from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from services import ai_studio as svc
from services.account_session import resolve_account_user
from services.content_access import is_owner_admin
from utils.rate_limit import check_ip_rate_limit

router = APIRouter(prefix="/api/v1/ai-studio", tags=["ai-studio"])
Auth = Header(default=None, alias="Authorization")


class PhotoBody(BaseModel):
    image: str


class IdeaBody(BaseModel):
    idea: str
    kind: str = "image"


class TopupBody(BaseModel):
    amount: int


class OrderBody(BaseModel):
    template: str
    params: dict[str, Any] = {}


class CoverBody(BaseModel):
    preset: str
    job_id: int


class SettingsBody(BaseModel):
    enabled: Optional[bool] = None
    kaspi_phone: Optional[str] = None
    kaspi_name: Optional[str] = None
    packs: Optional[list[list[int]]] = None
    prices: Optional[dict[str, int]] = None
    dm_voice: Optional[str] = None
    usd_rate: Optional[float] = None
    markup: Optional[float] = None
    welcome_credits: Optional[int] = None


async def _access(db, authorization) -> tuple[Optional[str], bool, dict]:
    """(user id or None, is owner, settings). While the studio is off it exists only for the owner."""
    settings = await svc.get_settings(db)
    user = await resolve_account_user(db, authorization)
    owner = await is_owner_admin(db, authorization) or svc.is_tester(user, settings)
    if not settings["enabled"] and not owner:
        raise HTTPException(404, "Раздел скоро откроется")
    return (str(user.id) if user else None), owner, settings


def _signed_in(user_id: Optional[str]) -> str:
    if not user_id:
        raise HTTPException(401, "Войдите в аккаунт по номеру телефона")
    return user_id


def _fail(exc: svc.StudioError):
    raise HTTPException(400, str(exc)) from None


@router.get("")
async def view(authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    user_id, owner, settings = await _access(db, authorization)
    mine, welcome = None, 0
    if user_id:
        welcome = await svc.give_welcome(db, user_id)
        mine = {"balance": await svc.balance(db, user_id), "jobs": await svc.own_jobs(db, user_id),
                "topups": await svc.own_topups(db, user_id)}
    return {"open": settings["enabled"], "owner_test": owner and not settings["enabled"], "free": owner,
            "catalog": svc.catalog(settings), "presets": svc.ai_presets.public_list(settings, await svc.preset_uses(db), svc.now().date().isoformat()), "models": svc.ai_models.public_catalog(settings), "packs": settings["packs"],
            "kaspi": {"phone": settings["kaspi_phone"], "name": settings["kaspi_name"]}, "signed_in": bool(user_id), "mine": mine, "welcome": welcome,
            "welcome_credits": settings["welcome_credits"]}


@router.post("/photos")
async def upload(body: PhotoBody, request: Request, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    check_ip_rate_limit(request, key_prefix="ai_studio_photo", window_seconds=3600, max_hits=30)
    user_id = _signed_in((await _access(db, authorization))[0])
    try:
        return {"key": await svc.save_upload(db, user_id, body.image)}
    except svc.StudioError as exc:
        _fail(exc)


@router.post("/prompt/improve")
async def improve_prompt(body: IdeaBody, request: Request, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    check_ip_rate_limit(request, key_prefix="ai_studio_improve", window_seconds=3600, max_hits=30)
    _signed_in((await _access(db, authorization))[0])
    idea = body.idea.strip()
    if not 3 <= len(idea) <= 600:
        raise HTTPException(400, "Напишите идею — хотя бы пару слов")
    return {"prompt": await svc.ai_prompt.improve(idea, body.kind)}


@router.post("/topups")
async def topup(body: TopupBody, request: Request, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    check_ip_rate_limit(request, key_prefix="ai_studio_topup", window_seconds=3600, max_hits=10)
    user_id = _signed_in((await _access(db, authorization))[0])
    try:
        made = await svc.create_topup(db, user_id, body.amount)
    except svc.StudioError as exc:
        _fail(exc)
    await svc.notify_topup(db, made, user_id)
    return made


@router.post("/orders")
async def order(body: OrderBody, request: Request, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    check_ip_rate_limit(request, key_prefix="ai_studio_order", window_seconds=3600, max_hits=20)
    user_id, owner, _ = await _access(db, authorization)
    try:
        return await svc.create_job(db, _signed_in(user_id), body.template, body.params, free=owner)
    except svc.StudioError as exc:
        _fail(exc)


@router.get("/orders/{job_id}")
async def order_status(job_id: int, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    user_id = _signed_in((await _access(db, authorization))[0])
    job = next((j for j in await svc.own_jobs(db, user_id, 50) if j["id"] == job_id), None)
    if not job:
        raise HTTPException(404, "Заказ не найден")
    return job


@router.get("/files/{key}.jpg")
async def file(key: str, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    """Results are opened by their unguessable link (to download or share); photos only by their owner."""
    found = await svc.file_of(db, key)
    if not found:
        raise HTTPException(404, "Файл не найден")
    mime, data, owner_id = found
    if not await _is_result(db, key):
        user = await resolve_account_user(db, authorization)
        if not user or str(user.id) != owner_id:
            raise HTTPException(404, "Файл не найден")
    return Response(data, media_type=mime, headers={"Cache-Control": "private, max-age=86400"})


async def _is_result(db, key: str) -> bool:
    return bool(await db.scalar(text("SELECT 1 FROM ai_files WHERE key = :k AND kind IN ('result', 'cover')"), {"k": key}))


async def _admin(authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    if not await is_owner_admin(db, authorization):
        raise HTTPException(403, "Доступ только для администратора")


@router.get("/admin", dependencies=[Depends(_admin)])
async def admin(db: AsyncSession = Depends(get_db)):
    return await svc.admin_view(db)


@router.put("/admin/settings", dependencies=[Depends(_admin)])
async def admin_settings(body: SettingsBody, db: AsyncSession = Depends(get_db)):
    return await svc.save_settings(db, body.model_dump(exclude_none=True))


@router.put("/admin/cover", dependencies=[Depends(_admin)])
async def admin_cover(body: CoverBody, db: AsyncSession = Depends(get_db)):
    try:
        return await svc.set_cover(db, body.preset, body.job_id)
    except svc.StudioError as exc:
        _fail(exc)
