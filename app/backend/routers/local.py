"""District pages put together from the news and the directory (see services/local_pages.py and services/today.py)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from services import local_pages, today
from services.module_settings import is_module_enabled

router = APIRouter(prefix="/api/v1/local", tags=["local"])


@router.get("/topics")
async def topics(db: AsyncSession = Depends(get_db)) -> dict:
    return {"items": local_pages.links(await local_pages.places_by_topic(db)) if await is_module_enabled(db, "directory") else []}


@router.get("/topics/{slug}")
async def topic(slug: str, db: AsyncSession = Depends(get_db)) -> dict:
    page = await local_pages.topic_page(db, slug) if await is_module_enabled(db, "directory") else None
    if page is None:
        raise HTTPException(404, "Раздел не найден")
    return page


@router.get("/outages")
async def outages(db: AsyncSession = Depends(get_db)) -> dict:
    return await today.outages_page(db)


@router.get("/today")
async def district_today(db: AsyncSession = Depends(get_db)) -> dict:
    return await today.page(db)
