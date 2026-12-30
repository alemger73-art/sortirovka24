"""What DÄM ALEM customers order most: counted from real orders, no manual list."""
import json
from collections import Counter
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from models.food_orders import Food_orders

DAYS = 30
LIMIT = 12
RECENT_ORDERS = 2000


def _lines(raw):
    try:
        items = json.loads(raw or '[]')
    except (TypeError, ValueError):
        return []
    return [i for i in items if isinstance(i, dict)] if isinstance(items, list) else []


async def best_sellers(db, now: datetime | None = None) -> list[int]:
    """Menu ids ordered by the number of portions sold in the last month; cancelled orders do not count."""
    since = ((now or datetime.now(timezone.utc)) - timedelta(days=DAYS)).isoformat()
    rows = await db.execute(
        select(Food_orders.order_items)
        .where(Food_orders.created_at >= since, Food_orders.status != 'cancelled')
        .order_by(Food_orders.id.desc()).limit(RECENT_ORDERS))
    sold = Counter()
    for (raw,) in rows:
        for line in _lines(raw):
            item_id, quantity = line.get('id'), line.get('quantity') or 1
            if isinstance(item_id, int) and item_id > 0 and isinstance(quantity, (int, float)) and quantity > 0:
                sold[item_id] += quantity
    return [item_id for item_id, _ in sold.most_common(LIMIT)]
