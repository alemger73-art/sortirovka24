"""Город агентов (/gorod/index.html): карта района и заказы DAM ALEM. Видит только владелец."""
from pathlib import Path

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from services import gorod as svc
from services.content_access import is_owner_admin

SCENE = Path(__file__).resolve().parent.parent / "assets" / "gorod" / "scene.json.gz"


async def owner_only(authorization: str | None = Header(default=None), db: AsyncSession = Depends(get_db)) -> None:
    if not await is_owner_admin(db, authorization):
        raise HTTPException(404, "Раздел закрыт")


router = APIRouter(prefix="/api/v1/gorod", tags=["gorod"], dependencies=[Depends(owner_only)])


@router.get("/scene")
async def scene():
    return FileResponse(SCENE, media_type="application/json",
                        headers={"Content-Encoding": "gzip", "Cache-Control": "private, max-age=86400"})


@router.get("/orders")
async def orders(db: AsyncSession = Depends(get_db)):
    return {"orders": await svc.orders(db)}
