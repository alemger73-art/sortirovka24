"""Город агентов: заказы DAM ALEM для 3D-карты владельца. Только чтение, без имён, телефонов и квартир."""
from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from models.food_orders import Food_orders
from services.dam_order_workflow import order_day
from services.food_operations import scope

ALMATY = timezone(timedelta(hours=5))
ACTIVE = ("new", "confirmed", "preparing", "ready", "in_progress")
CLOSED = ("done", "cancelled")
LIMIT = 60
_FLAT = re.compile(r"[\s,;]*(?:кв(?:артира)?|под(?:ъезд|ьезд)?|эт(?:аж)?|домофон|код)\b.*$", re.IGNORECASE | re.DOTALL)


def house_only(address: str | None) -> str:
    """«ул. Дружбы, 121, кв. 5, подъезд 2» → «ул. Дружбы, 121»."""
    return _FLAT.sub("", (address or "").strip())[:120]


def _json(value, default):
    try:
        result = json.loads(value or "")
    except (TypeError, ValueError):
        return default
    return result if isinstance(result, type(default)) else default


def view(order: Food_orders) -> dict:
    pickup = order.delivery_method not in ("delivery", "доставка")
    point = _json(order.pricing_snapshot, {}).get("dropoff_point") or {}
    return {
        "id": order.id,
        "status": order.status,
        "method": "pickup" if pickup else "delivery",
        "total": order.total_amount or 0,
        "count": len(_json(order.order_items, [])),
        "address": "" if pickup else house_only(order.delivery_address),
        "lat": None if pickup else point.get("lat"),
        "lng": None if pickup else point.get("lng"),
    }


async def orders(db) -> list[dict]:
    """Незакрытые заказы за двое суток и закрытые за сегодня (день по Алматы)."""
    today = datetime.now(ALMATY).date()
    recent = {today.isoformat(), (today - timedelta(days=1)).isoformat()}
    rows = (await db.scalars(
        select(Food_orders).where(await scope(db), Food_orders.status.in_(ACTIVE + CLOSED))
        .order_by(Food_orders.id.desc()).limit(LIMIT))).all()
    days = {row.id: order_day(row) for row in rows}
    return [view(row) for row in rows
            if (row.status in ACTIVE and days[row.id] in recent) or days[row.id] == today.isoformat()]
