import json
import logging
from typing import List, Optional


from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from pydantic import BaseModel, field_validator
from datetime import date
from urllib.parse import urlsplit
import re
from core.admin_guard import require_panel_admin
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from services.directory_entries import Directory_entriesService
from services import directory_osm_import
from services.telegram import notify_new_directory_suggestion
from utils.rate_limit import check_ip_rate_limit

# Set up logging
logger = logging.getLogger(__name__)

from services.module_settings import require_module

router = APIRouter(
    prefix="/api/v1/entities/directory_entries",
    tags=["directory_entries"],
    dependencies=[Depends(require_module("directory"))],
)


# ---------- Pydantic Schemas ----------
class DirectoryValidation(BaseModel):
    @field_validator('website', 'map_url', 'source_url', 'photo_url', check_fields=False)
    @classmethod
    def valid_url(cls, value):
        if not value: return value
        url = urlsplit(value)
        if url.scheme != 'https' or not url.hostname or url.username or url.password or len(value) > 2000:
            raise ValueError('Укажите полную HTTPS-ссылку без логина и пароля')
        return value

    @field_validator('latitude', check_fields=False)
    @classmethod
    def valid_latitude(cls, value):
        if value is not None and not -90 <= value <= 90:
            raise ValueError('Широта должна быть от -90 до 90')
        return value

    @field_validator('longitude', check_fields=False)
    @classmethod
    def valid_longitude(cls, value):
        if value is not None and not -180 <= value <= 180:
            raise ValueError('Долгота должна быть от -180 до 180')
        return value

    @field_validator('verified_at', check_fields=False)
    @classmethod
    def valid_date(cls, value):
        if value and date.fromisoformat(value) > date.today():
            raise ValueError('Дата проверки не может быть в будущем')
        return value

    @field_validator('phone', 'whatsapp', check_fields=False)
    @classmethod
    def valid_phone(cls, value):
        if not value: return value
        digits = re.sub(r'\D', '', value)
        if not re.fullmatch(r'[+\d\s()–-]+', value) or not 3 <= len(digits) <= 15:
            raise ValueError('Укажите один номер телефона без комментариев')
        return value.strip()

    @field_validator('entry_name', 'category', check_fields=False)
    @classmethod
    def required_text(cls, value):
        if not value or not value.strip() or len(value) > 200:
            raise ValueError('Заполните название и категорию (до 200 символов)')
        return value.strip()

    @field_validator('description', 'opening_hours', 'address', check_fields=False)
    @classmethod
    def bounded_text(cls, value):
        if value and len(value) > 4000: raise ValueError('Максимум 4000 символов')
        return value


def directory_admin(request: Request) -> bool:
    try:
        require_panel_admin(request)
        return True
    except HTTPException:
        return False


class Directory_entriesData(DirectoryValidation):
    """Entity data schema (for create/update)"""
    entry_name: str
    category: str
    address: str = None
    phone: str = None
    description: str = None
    sort_order: int = None
    created_at: str = None
    opening_hours: Optional[str] = None
    website: Optional[str] = None
    map_url: Optional[str] = None
    whatsapp: Optional[str] = None
    source_url: Optional[str] = None
    verified_at: Optional[str] = None
    is_published: Optional[bool] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    photo_url: Optional[str] = None



class Directory_entriesUpdateData(DirectoryValidation):
    """Update entity data (partial updates allowed)"""
    entry_name: Optional[str] = None
    category: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    description: Optional[str] = None
    sort_order: Optional[int] = None
    created_at: Optional[str] = None
    opening_hours: Optional[str] = None
    website: Optional[str] = None
    map_url: Optional[str] = None
    whatsapp: Optional[str] = None
    source_url: Optional[str] = None
    verified_at: Optional[str] = None
    is_published: Optional[bool] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    photo_url: Optional[str] = None



class Directory_entriesResponse(BaseModel):
    """Entity response schema"""
    id: int
    entry_name: Optional[str] = None
    category: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    description: Optional[str] = None
    sort_order: Optional[int] = None
    created_at: Optional[str] = None
    opening_hours: Optional[str] = None
    website: Optional[str] = None
    map_url: Optional[str] = None
    whatsapp: Optional[str] = None
    source_url: Optional[str] = None
    verified_at: Optional[str] = None
    is_published: Optional[bool] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    photo_url: Optional[str] = None
    suggested_by: Optional[str] = None


    class Config:
        from_attributes = True


SUGGESTIONS_PER_HOUR = 5


class DirectorySuggestion(DirectoryValidation):
    """What anyone may send through «Добавить организацию». Always saved as a draft for the owner to check."""
    entry_name: str
    category: str
    address: Optional[str] = None
    phone: Optional[str] = None
    whatsapp: Optional[str] = None
    website: Optional[str] = None
    opening_hours: Optional[str] = None
    description: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    is_owner: bool = False


class Directory_entriesListResponse(BaseModel):
    """List response schema"""
    items: List[Directory_entriesResponse]
    total: int
    skip: int
    limit: int


class Directory_entriesBatchCreateRequest(BaseModel):
    """Batch create request"""
    items: List[Directory_entriesData]


class Directory_entriesBatchUpdateItem(BaseModel):
    """Batch update item"""
    id: int
    updates: Directory_entriesUpdateData


class Directory_entriesBatchUpdateRequest(BaseModel):
    """Batch update request"""
    items: List[Directory_entriesBatchUpdateItem]


class Directory_entriesBatchDeleteRequest(BaseModel):
    """Batch delete request"""
    ids: List[int]


# ---------- Routes ----------
@router.get("", response_model=Directory_entriesListResponse)
async def query_directory_entriess(
    query: str = Query(None, description="Query conditions (JSON string)"),
    sort: str = Query(None, description="Sort field (prefix with '-' for descending)"),
    skip: int = Query(0, ge=0, description="Number of records to skip"),
    limit: int = Query(20, ge=1, le=2000, description="Max number of records to return"),
    fields: str = Query(None, description="Comma-separated list of fields to return"),
    db: AsyncSession = Depends(get_db),
    admin: bool = Depends(directory_admin),
):
    """Query directory_entriess with filtering, sorting, and pagination"""
    logger.debug(f"Querying directory_entriess: query={query}, sort={sort}, skip={skip}, limit={limit}, fields={fields}")
    
    service = Directory_entriesService(db, include_drafts=admin)
    try:
        # Parse query JSON if provided
        query_dict = None
        if query:
            try:
                query_dict = json.loads(query)
            except json.JSONDecodeError:
                raise HTTPException(status_code=400, detail="Invalid query JSON format")
        
        result = await service.get_list(
            skip=skip, 
            limit=limit,
            query_dict=query_dict,
            sort=sort,
        )
        logger.debug(f"Found {result['total']} directory_entriess")
        return result
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error querying directory_entriess: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")


@router.get("/all", response_model=Directory_entriesListResponse)
async def query_directory_entriess_all(
    query: str = Query(None, description="Query conditions (JSON string)"),
    sort: str = Query(None, description="Sort field (prefix with '-' for descending)"),
    skip: int = Query(0, ge=0, description="Number of records to skip"),
    limit: int = Query(20, ge=1, le=2000, description="Max number of records to return"),
    fields: str = Query(None, description="Comma-separated list of fields to return"),
    db: AsyncSession = Depends(get_db),
    admin: bool = Depends(directory_admin),
):
    # Query directory_entriess with filtering, sorting, and pagination without user limitation
    logger.debug(f"Querying directory_entriess: query={query}, sort={sort}, skip={skip}, limit={limit}, fields={fields}")

    service = Directory_entriesService(db, include_drafts=admin)
    try:
        # Parse query JSON if provided
        query_dict = None
        if query:
            try:
                query_dict = json.loads(query)
            except json.JSONDecodeError:
                raise HTTPException(status_code=400, detail="Invalid query JSON format")

        result = await service.get_list(
            skip=skip,
            limit=limit,
            query_dict=query_dict,
            sort=sort
        )
        logger.debug(f"Found {result['total']} directory_entriess")
        return result
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error querying directory_entriess: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")


@router.get("/{id}", response_model=Directory_entriesResponse)
async def get_directory_entries(
    id: int,
    fields: str = Query(None, description="Comma-separated list of fields to return"),
    db: AsyncSession = Depends(get_db),
    admin: bool = Depends(directory_admin),
):
    """Get a single directory_entries by ID"""
    logger.debug(f"Fetching directory_entries with id: {id}, fields={fields}")
    
    service = Directory_entriesService(db, include_drafts=admin)
    try:
        result = await service.get_by_id(id)
        if not result:
            logger.warning(f"Directory_entries with id {id} not found")
            raise HTTPException(status_code=404, detail="Directory_entries not found")
        
        return result
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching directory_entries {id}: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")


@router.post("", response_model=Directory_entriesResponse, status_code=201, dependencies=[Depends(require_panel_admin)])
async def create_directory_entries(
    data: Directory_entriesData,
    db: AsyncSession = Depends(get_db),
):
    """Create a new directory_entries"""
    logger.debug(f"Creating new directory_entries with data: {data}")
    
    service = Directory_entriesService(db)
    try:
        result = await service.create(data.model_dump())
        if not result:
            raise HTTPException(status_code=400, detail="Failed to create directory_entries")
        
        logger.info(f"Directory_entries created successfully with id: {result.id}")
        return result
    except HTTPException:
        raise
    except ValueError as e:
        logger.error(f"Validation error creating directory_entries: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error creating directory_entries: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")


@router.post("/suggest", status_code=201)
async def suggest_directory_entry(data: DirectorySuggestion, request: Request, db: AsyncSession = Depends(get_db)):
    """Public form: a resident or an owner proposes an organisation. Nothing is shown until the owner publishes it."""
    check_ip_rate_limit(request, key_prefix="directory_suggest", max_hits=SUGGESTIONS_PER_HOUR, window_seconds=3600,
                        message="Слишком много заявок с вашего IP. Попробуйте позже.")
    has_point = data.latitude is not None and data.longitude is not None
    if not (data.phone or data.address or has_point):
        raise HTTPException(status_code=422, detail="Укажите телефон, адрес или точку на карте — иначе организацию не найти.")
    draft = {**data.model_dump(exclude={"is_owner"}), "suggested_by": "owner" if data.is_owner else "resident", "is_published": False}
    created = await Directory_entriesService(db).create(draft)
    try:
        await notify_new_directory_suggestion(draft)
    except Exception as e:  # the suggestion is saved; a missed notification must not fail the form
        logger.warning(f"Directory suggestion {created.id} saved, Telegram notification failed: {e}")
    return {"success": True}


@router.post("/import-osm", dependencies=[Depends(require_panel_admin)])
async def import_directory_drafts_from_osm(db: AsyncSession = Depends(get_db)):
    """Load organisations of the district from OpenStreetMap as unpublished drafts."""
    try:
        elements = await directory_osm_import.fetch_elements()
    except Exception as e:
        logger.warning(f"OpenStreetMap import failed: {e}")
        raise HTTPException(status_code=502, detail="OpenStreetMap сейчас не отвечает. Попробуйте через несколько минут.")
    return await directory_osm_import.import_drafts(db, elements)


@router.post("/batch", response_model=List[Directory_entriesResponse], status_code=201, dependencies=[Depends(require_panel_admin)])
async def create_directory_entriess_batch(
    request: Directory_entriesBatchCreateRequest,
    db: AsyncSession = Depends(get_db),
):
    """Create multiple directory_entriess in a single request"""
    logger.debug(f"Batch creating {len(request.items)} directory_entriess")
    
    service = Directory_entriesService(db)
    results = []
    
    try:
        for item_data in request.items:
            result = await service.create(item_data.model_dump())
            if result:
                results.append(result)
        
        logger.info(f"Batch created {len(results)} directory_entriess successfully")
        return results
    except HTTPException:
        raise
    except Exception as e:
        await db.rollback()
        logger.error(f"Error in batch create: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Batch create failed: {str(e)}")


@router.put("/batch", response_model=List[Directory_entriesResponse], dependencies=[Depends(require_panel_admin)])
async def update_directory_entriess_batch(
    request: Directory_entriesBatchUpdateRequest,
    db: AsyncSession = Depends(get_db),
):
    """Update multiple directory_entriess in a single request"""
    logger.debug(f"Batch updating {len(request.items)} directory_entriess")
    
    service = Directory_entriesService(db)
    results = []
    
    try:
        for item in request.items:
            # Only include non-None values for partial updates
            update_dict = {k: v for k, v in item.updates.model_dump().items() if v is not None}
            result = await service.update(item.id, update_dict)
            if result:
                results.append(result)
        
        logger.info(f"Batch updated {len(results)} directory_entriess successfully")
        return results
    except HTTPException:
        raise
    except Exception as e:
        await db.rollback()
        logger.error(f"Error in batch update: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Batch update failed: {str(e)}")


@router.put("/{id}", response_model=Directory_entriesResponse, dependencies=[Depends(require_panel_admin)])
async def update_directory_entries(
    id: int,
    data: Directory_entriesUpdateData,
    db: AsyncSession = Depends(get_db),
):
    """Update an existing directory_entries"""
    logger.debug(f"Updating directory_entries {id} with data: {data}")

    service = Directory_entriesService(db)
    try:
        # Only include non-None values for partial updates
        update_dict = {k: v for k, v in data.model_dump().items() if v is not None}
        result = await service.update(id, update_dict)
        if not result:
            logger.warning(f"Directory_entries with id {id} not found for update")
            raise HTTPException(status_code=404, detail="Directory_entries not found")
        
        logger.info(f"Directory_entries {id} updated successfully")
        return result
    except HTTPException:
        raise
    except ValueError as e:
        logger.error(f"Validation error updating directory_entries {id}: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error updating directory_entries {id}: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")


@router.delete("/batch", dependencies=[Depends(require_panel_admin)])
async def delete_directory_entriess_batch(
    request: Directory_entriesBatchDeleteRequest,
    db: AsyncSession = Depends(get_db),
):
    """Delete multiple directory_entriess by their IDs"""
    logger.debug(f"Batch deleting {len(request.ids)} directory_entriess")
    
    service = Directory_entriesService(db)
    deleted_count = 0
    
    try:
        for item_id in request.ids:
            success = await service.delete(item_id)
            if success:
                deleted_count += 1
        
        logger.info(f"Batch deleted {deleted_count} directory_entriess successfully")
        return {"message": f"Successfully deleted {deleted_count} directory_entriess", "deleted_count": deleted_count}
    except HTTPException:
        raise
    except Exception as e:
        await db.rollback()
        logger.error(f"Error in batch delete: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Batch delete failed: {str(e)}")


@router.delete("/{id}", dependencies=[Depends(require_panel_admin)])
async def delete_directory_entries(
    id: int,
    db: AsyncSession = Depends(get_db),
):
    """Delete a single directory_entries by ID"""
    logger.debug(f"Deleting directory_entries with id: {id}")
    
    service = Directory_entriesService(db)
    try:
        success = await service.delete(id)
        if not success:
            logger.warning(f"Directory_entries with id {id} not found for deletion")
            raise HTTPException(status_code=404, detail="Directory_entries not found")
        
        logger.info(f"Directory_entries {id} deleted successfully")
        return {"message": "Directory_entries deleted successfully", "id": id}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error deleting directory_entries {id}: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")