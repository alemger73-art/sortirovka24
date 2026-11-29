"""Draft organisations for the district map from OpenStreetMap (ODbL, © OpenStreetMap contributors).

Everything is saved as an unpublished draft: the owner checks each card and publishes it himself.
Rows are matched by their OpenStreetMap link, so a repeated import never duplicates or overwrites.
"""
import re
from typing import Any, Dict, Iterable, List, Optional

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models.directory_entries import Directory_entries

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
# Karaganda-Sortirovochnaya and the settlements around it (Рабочий посёлок), about 5 km each way
# from the district centre: south, west, north, east. Extra places only become drafts.
DISTRICT_BBOX = (49.930, 73.140, 50.025, 73.290)
MAX_DRAFTS = 1500

FOOD_SHOPS = {"supermarket", "convenience", "greengrocer", "butcher", "bakery", "confectionery", "dairy", "seafood", "beverages"}
BEAUTY_SHOPS = {"hairdresser", "beauty", "cosmetics"}
CAR_SHOPS = {"car_repair", "car_parts", "tyres", "car"}
AMENITY_CATEGORIES = {
    "pharmacy": "Аптеки",
    "clinic": "Медицина", "hospital": "Медицина", "doctors": "Медицина", "dentist": "Медицина",
    "cafe": "Кафе и рестораны", "restaurant": "Кафе и рестораны", "fast_food": "Кафе и рестораны",
    "bar": "Кафе и рестораны", "pub": "Кафе и рестораны",
    "bank": "Банки и банкоматы", "atm": "Банки и банкоматы",
    "school": "Образование", "college": "Образование", "kindergarten": "Детские сады",
    "post_office": "Почта", "police": "Полиция",
    "fuel": "Авто", "car_wash": "Авто",
    "library": "Досуг и спорт", "community_centre": "Досуг и спорт",
}
LEISURE_CATEGORIES = {"fitness_centre": "Досуг и спорт", "sports_centre": "Досуг и спорт"}
ATM_NAME = "Банкомат"


def overpass_query(bbox: Iterable[float] = DISTRICT_BBOX) -> str:
    box = ",".join(f"{value:.5f}" for value in bbox)
    return (
        "[out:json][timeout:60];("
        f'nwr["shop"]({box});nwr["amenity"]({box});nwr["leisure"~"^(fitness_centre|sports_centre)$"]({box});'
        ");out center tags;"
    )


def category_of(tags: Dict[str, str]) -> Optional[str]:
    shop = tags.get("shop")
    if shop:
        if shop in FOOD_SHOPS:
            return "Продукты"
        if shop in BEAUTY_SHOPS:
            return "Красота"
        if shop in CAR_SHOPS:
            return "Авто"
        return None if shop in {"vacant", "no"} else "Магазины"
    return AMENITY_CATEGORIES.get(tags.get("amenity", "")) or LEISURE_CATEGORIES.get(tags.get("leisure", ""))


def first_phone(raw: str) -> Optional[str]:
    """One clean number out of an OSM phone tag («+7 7212 11-22-33; 8 700 …»)."""
    candidate = re.split(r"[;,]", raw or "")[0].strip()
    digits = re.sub(r"\D", "", candidate)
    if not re.fullmatch(r"[+\d\s()–-]+", candidate) or not 3 <= len(digits) <= 15:
        return None
    return candidate


def https_only(raw: str) -> Optional[str]:
    value = (raw or "").strip()
    return value if value.startswith("https://") and len(value) <= 2000 else None


def draft_from_element(element: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Turn one Overpass element into a directory draft, or None when it is not worth a card."""
    tags = element.get("tags") or {}
    category = category_of(tags)
    point = element if "lat" in element else element.get("center") or {}
    latitude, longitude = point.get("lat"), point.get("lon")
    if not category or latitude is None or longitude is None:
        return None
    name = (tags.get("name:ru") or tags.get("name") or "").strip()
    if not name and tags.get("amenity") == "atm":
        name = " ".join(part for part in (ATM_NAME, (tags.get("operator") or "").strip()) if part)
    if not name:
        return None
    address = ", ".join(part for part in (tags.get("addr:street"), tags.get("addr:housenumber")) if part)
    return {
        "entry_name": name[:200],
        "category": category,
        "address": address or None,
        "phone": first_phone(tags.get("contact:phone") or tags.get("phone") or ""),
        "website": https_only(tags.get("contact:website") or tags.get("website") or ""),
        "opening_hours": (tags.get("opening_hours") or "").strip()[:4000] or None,
        "latitude": float(latitude),
        "longitude": float(longitude),
        "source_url": f"https://www.openstreetmap.org/{element.get('type')}/{element.get('id')}",
        "is_published": False,
    }


async def fetch_elements() -> List[Dict[str, Any]]:
    headers = {"User-Agent": "sortirovka24.kz district directory (admin import)"}
    async with httpx.AsyncClient(timeout=90, headers=headers) as client:
        response = await client.post(OVERPASS_URL, data={"data": overpass_query()})
        response.raise_for_status()
        return response.json().get("elements") or []


async def import_drafts(db: AsyncSession, elements: List[Dict[str, Any]]) -> Dict[str, int]:
    """Save new drafts; anything already imported (same OpenStreetMap link) is left untouched."""
    known = set((await db.execute(select(Directory_entries.source_url))).scalars().all())
    added = skipped = 0
    for element in elements:
        draft = draft_from_element(element)
        if not draft or draft["source_url"] in known or added >= MAX_DRAFTS:
            skipped += 1
            continue
        known.add(draft["source_url"])
        db.add(Directory_entries(**draft))
        added += 1
    await db.commit()
    return {"added": added, "skipped": skipped}
