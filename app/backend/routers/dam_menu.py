"""Business-scoped menu administration. Public catalog never grants write access."""
from fastapi import APIRouter, Depends, Response
from core.database import get_db
from core.food_staff_guard import food_owner
from services import menu_configuration as menu
from services.dam_best_sellers import best_sellers

router = APIRouter(prefix='/api/v1/dam-alem/menu', tags=['dam-menu'])


import os
import time

_catalog_cache: dict = {'at': 0.0, 'data': None}
_popular_cache: dict = {'at': 0.0, 'data': None}
POPULAR_TTL_SECONDS = 600


def _catalog_ttl() -> float:
    # Many visitors open the menu at once: build it at most once per few seconds.
    if os.getenv('APP_ENV') == 'test' or os.getenv('ENVIRONMENT') == 'test':
        return 0.0
    try:
        return max(0.0, min(60.0, float(os.getenv('MENU_CACHE_SECONDS', '10'))))
    except ValueError:
        return 10.0


def forget_catalog() -> None:
    _catalog_cache['at'], _catalog_cache['data'] = 0.0, None


@router.get('/catalog')
async def public_catalog(response: Response, db=Depends(get_db)):
    response.headers['Cache-Control'] = 'no-store'
    ttl = _catalog_ttl()
    if ttl and _catalog_cache['data'] is not None and time.monotonic() - _catalog_cache['at'] < ttl:
        return _catalog_cache['data']
    data = await menu.catalog(db)
    if ttl:
        _catalog_cache['at'], _catalog_cache['data'] = time.monotonic(), data
    return data


@router.get('/popular')
async def popular_items(db=Depends(get_db)):
    """Best sellers of the last month, most ordered first: the menu shows them as «Хиты»."""
    if _popular_cache['data'] is not None and time.monotonic() - _popular_cache['at'] < POPULAR_TTL_SECONDS and _catalog_ttl():
        return _popular_cache['data']
    data = {'item_ids': await best_sellers(db)}
    _popular_cache['at'], _popular_cache['data'] = time.monotonic(), data
    return data


@router.get('/manage')
async def owner_catalog(response: Response, db=Depends(get_db), owner=Depends(food_owner)):
    response.headers['Cache-Control'] = 'no-store'
    return await menu.catalog(db, owner=True)


def actor(claims):
    return {'id': str(claims.get('staff_id') or claims.get('sub')), 'role': claims['access_role']}


@router.post('/groups', status_code=201)
async def create_group(body: menu.GroupInput, db=Depends(get_db), owner=Depends(food_owner)):
    row = await menu.save_group(db, body, actor(owner))
    await db.commit()
    return menu.serial(row)


@router.put('/groups/{row_id}')
async def edit_group(row_id: int, body: menu.GroupInput, db=Depends(get_db), owner=Depends(food_owner)):
    row = await menu.save_group(db, body, actor(owner), row_id)
    await db.commit()
    return menu.serial(row)


@router.post('/items', status_code=201)
async def create_item(body: menu.ItemInput, db=Depends(get_db), owner=Depends(food_owner)):
    row = await menu.save_item(db, body, actor(owner))
    await db.commit()
    return menu.serial(row)


@router.put('/items/{row_id}')
async def edit_item(row_id: int, body: menu.ItemInput, db=Depends(get_db), owner=Depends(food_owner)):
    row = await menu.save_item(db, body, actor(owner), row_id)
    await db.commit()
    return menu.serial(row)


class Selection(menu.Strict):
    id: int
    quantity: int = 1
    modifiers: list[dict] = []
    choices: list[dict] = []


@router.post('/line-quote')
async def line_quote(body: Selection, db=Depends(get_db)):
    # Uses the exact order validator, not a second pricing implementation.
    import json
    from fastapi import HTTPException
    from services.food_order_validation import validate_food_order
    rests = await menu.restaurants(db)
    if not rests:
        raise HTTPException(409, 'Меню временно недоступно')
    _, lines, total = await validate_food_order(db, {
        'restaurant_id': rests[0].id, 'customer_name': 'Расчёт меню', 'customer_phone': '',
        'delivery_method': 'dine_in', 'order_items': json.dumps([body.model_dump()]),
    }, staff_quote=True, catalog_only=True)
    return {'item': lines[0], 'total': total}
