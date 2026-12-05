"""Sortirovka streets and houses from OpenStreetMap, kept on our side.

The public geocoder answers slowly, cuts us off after a burst of requests and misreads how people write
a street («Уранова 10» for «Урановый переулок, 10»). Once a month the app downloads the streets and numbered
houses of the delivery area, keeps them in the database and answers from memory. A house OSM does not have
is placed between its neighbours on the same street; a street with no numbered houses falls back to its middle.
Map data © OpenStreetMap contributors (ODbL).
"""
from __future__ import annotations

import asyncio
import logging
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple

import httpx
from sqlalchemy import text

logger = logging.getLogger(__name__)

Point = Tuple[float, float]

BBOX = (49.90, 73.05, 50.05, 73.32)          # south, west, north, east: Sortirovka, Майкудук, Рабочий посёлок
OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "Sortirovka24/1.0 (delivery zones; contact@sortirovka24.kz)"
REFRESH_AFTER = timedelta(days=30)
RETRY_AFTER_S = 3600
TABLE = "geo_osm_addresses"

_STREET_TYPES = re.compile(
    r"\b(?:улица|ул|переулок|пер|проспект|пр-т|пр|проезд|тупик|туп|бульвар|бул|микрорайон|мкр|шоссе|площадь|пл)\b\.?",
    re.IGNORECASE,
)


def street_key(name: str) -> str:
    """One key for every way people write a street: «Урановый переулок», «пер. Урановый», «Уранова» → «уранов»."""
    s = (name or "").lower().replace("ё", "е")
    s = _STREET_TYPES.sub(" ", s)
    s = re.sub(r"[^\w\s-]", " ", s)
    words = s.split()
    if not words:
        return ""
    last = words[-1]
    if len(last) > 4 and last.endswith(("ова", "ева", "ина", "ына")):
        last = last[:-1]
    elif len(last) > 4 and last.endswith(("ый", "ий", "ой", "ая", "яя", "ое", "ее")):
        last = last[:-2]
    words[-1] = last
    return " ".join(words)


def house_key(house: str) -> str:
    return re.sub(r"[\s\"«»]", "", (house or "").lower())


def _number(house: str) -> Optional[int]:
    m = re.match(r"\d+", house or "")
    return int(m.group()) if m else None


class AddressIndex:
    def __init__(self, rows: List[Tuple[str, str, float, float]]):
        """rows: (street name, house number or '' for a piece of street, lat, lng)."""
        self.houses: Dict[str, Dict[str, Point]] = {}
        self.street_points: Dict[str, List[Point]] = {}
        for street, house, lat, lng in rows:
            key = street_key(street)
            if not key:
                continue
            if house:
                self.houses.setdefault(key, {})[house_key(house)] = (lat, lng)
            else:
                self.street_points.setdefault(key, []).append((lat, lng))

    def __len__(self) -> int:
        return sum(len(h) for h in self.houses.values())

    def find(self, street: str, house: str) -> Optional[Point]:
        key = street_key(street)
        houses = self.houses.get(key, {})
        if not houses and key not in self.street_points:
            return None
        exact = houses.get(house_key(house))
        if exact:
            return exact
        return self._between_neighbours(houses, _number(house)) or self._middle(key, houses)

    @staticmethod
    def _between_neighbours(houses: Dict[str, Point], number: Optional[int]) -> Optional[Point]:
        if number is None:
            return None
        numbered = [(n, p) for h, p in houses.items() if (n := _number(h)) is not None]
        same_side = [(n, p) for n, p in numbered if n % 2 == number % 2] or numbered
        below = max((x for x in same_side if x[0] < number), default=None, key=lambda x: x[0])
        above = min((x for x in same_side if x[0] > number), default=None, key=lambda x: x[0])
        if below and above:
            t = (number - below[0]) / (above[0] - below[0])
            return (below[1][0] + t * (above[1][0] - below[1][0]), below[1][1] + t * (above[1][1] - below[1][1]))
        near = below or above
        # Past the last known house: the nearest one is closer than the street's middle, if it is not far off in numbers.
        return near[1] if near and abs(near[0] - number) <= 20 else None

    def _middle(self, key: str, houses: Dict[str, Point]) -> Optional[Point]:
        points = self.street_points.get(key) or list(houses.values())
        if not points:
            return None
        return (sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points))


_index: Optional[AddressIndex] = None
_lock = asyncio.Lock()
_failed_at = 0.0


def find(street: str, house: str) -> Optional[Point]:
    """From memory only: never waits for the download (the first customer must not wait a minute)."""
    return _index.find(street, house) if _index else None


async def _ensure_table(db) -> None:
    await db.execute(text(f"CREATE TABLE IF NOT EXISTS {TABLE} (street VARCHAR(200) NOT NULL, house VARCHAR(40) NOT NULL, "
                          "lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL, fetched_at VARCHAR(32) NOT NULL)"))
    await db.commit()


def parse_overpass(payload: dict) -> List[Tuple[str, str, float, float]]:
    rows = []
    for el in payload.get("elements") or []:
        tags = el.get("tags") or {}
        center = el.get("center") or el
        lat, lng = center.get("lat"), center.get("lon")
        if lat is None or lng is None:
            continue
        if tags.get("addr:street") and tags.get("addr:housenumber"):
            rows.append((tags["addr:street"], tags["addr:housenumber"], float(lat), float(lng)))
        elif tags.get("highway") and tags.get("name"):
            rows.append((tags["name"], "", float(lat), float(lng)))
    return rows


async def _download() -> List[Tuple[str, str, float, float]]:
    s, w, n, e = BBOX
    query = (f'[out:json][timeout:120];(way["highway"]["name"]({s},{w},{n},{e});'
             f'nwr["addr:housenumber"]["addr:street"]({s},{w},{n},{e}););out center tags;')
    async with httpx.AsyncClient(timeout=150.0, headers={"User-Agent": USER_AGENT}) as client:
        resp = await client.post(OVERPASS_URL, data={"data": query})
        resp.raise_for_status()
        return parse_overpass(resp.json())


async def refresh(session_maker) -> int:
    """Load the index from the database; download it again when it is missing or a month old."""
    global _index, _failed_at
    async with _lock:
        async with session_maker() as db:
            await _ensure_table(db)
            rows = (await db.execute(text(f"SELECT street, house, lat, lng, fetched_at FROM {TABLE}"))).all()
            fetched = max((r[4] for r in rows), default="")
            stale = not rows or fetched < (datetime.now(timezone.utc) - REFRESH_AFTER).isoformat()
            if stale and time.monotonic() - _failed_at > RETRY_AFTER_S:
                try:
                    fresh = await _download()
                    if len(fresh) > 100:                       # an empty or cut answer must not wipe a good index
                        stamp = datetime.now(timezone.utc).isoformat()
                        await db.execute(text(f"DELETE FROM {TABLE}"))
                        await db.execute(text(f"INSERT INTO {TABLE} (street, house, lat, lng, fetched_at) "
                                              "VALUES (:s, :h, :la, :ln, :f)"),
                                         [{"s": s[:200], "h": h[:40], "la": la, "ln": ln, "f": stamp} for s, h, la, ln in fresh])
                        await db.commit()
                        rows = [(s, h, la, ln, stamp) for s, h, la, ln in fresh]
                except Exception as exc:
                    _failed_at = time.monotonic()
                    logger.warning("OSM addresses not downloaded: %s", exc)
        if rows:
            _index = AddressIndex([(r[0], r[1], float(r[2]), float(r[3])) for r in rows])
        return len(_index) if _index else 0


async def run_forever(session_maker) -> None:
    while True:
        try:
            count = await refresh(session_maker)
            logger.info("Local addresses: %s houses", count)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("Local addresses not loaded: %s", exc)
        await asyncio.sleep(RETRY_AFTER_S if not _index else 24 * 3600)
