"""Speed cameras for the navigator: everybody reads them, only the portal's admin adds or removes."""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from core.admin_guard import require_panel_admin
from core.database import get_db
from services import nav_cameras as cameras

router = APIRouter(tags=["nav-cameras"])


def _admin(request: Request) -> None:
    require_panel_admin(request)


class CameraIn(BaseModel):
    latitude: float = Field(ge=49.5, le=50.3)      # Karaganda and around
    longitude: float = Field(ge=72.6, le=73.7)
    max_speed: Optional[int] = Field(default=None, ge=5, le=140)
    note: str = Field(default="", max_length=140)


@router.get("/api/v1/nav-cameras")
async def all_cameras(db: AsyncSession = Depends(get_db)):
    return {"items": await cameras.listing(db)}


@router.post("/api/v1/nav-cameras", status_code=201, dependencies=[Depends(_admin)])
async def add_camera(body: CameraIn, db: AsyncSession = Depends(get_db)):
    return await cameras.add(db, body.latitude, body.longitude, body.max_speed, body.note)


@router.delete("/api/v1/nav-cameras/{camera_id}", dependencies=[Depends(_admin)])
async def remove_camera(camera_id: int, db: AsyncSession = Depends(get_db)):
    if not await cameras.remove(db, camera_id):
        raise HTTPException(status_code=404, detail="Камера не найдена")
    return {"ok": True}
