"""Speed cameras for the navigator: warn the driver before them.

A table of its own (`nav_cameras`), created at runtime. It starts with the few cameras OpenStreetMap knows around
Karaganda; the owner adds the ones of Sortirovka from the map (tap the spot → «Камера здесь») and removes wrong ones.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import text

# OpenStreetMap, highway=speed_camera around Karaganda (ODbL), 04.12.2026
OSM_SEED = [
    (49.8085028, 73.0837884, 60, "osm:1240941427"),
    (49.8083621, 73.0841015, 60, "osm:1240941428"),
    (49.7826672, 73.1304971, 60, "osm:1240958069"),
    (50.0632678, 72.9858177, None, "osm:2037911014"),
    (50.0629429, 72.9872951, None, "osm:2037911967"),
]
_ready: set[int] = set()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


async def ensure_tables(db) -> None:
    key = id(getattr(db, "bind", None))
    if key in _ready:
        return
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    pk = "SERIAL PRIMARY KEY" if getattr(dialect, "name", "") == "postgresql" else "INTEGER PRIMARY KEY AUTOINCREMENT"   # numbered by the database itself
    stmt = (f"CREATE TABLE IF NOT EXISTS nav_cameras (id {pk}, latitude FLOAT NOT NULL, longitude FLOAT NOT NULL, "
            "max_speed INTEGER, source VARCHAR(40), note VARCHAR(140), created_at VARCHAR(32))")
    try:
        await db.execute(text(stmt)); await db.commit()
    except Exception:
        await db.rollback(); await db.execute(text(stmt)); await db.commit()
    if not (await db.execute(text("SELECT COUNT(*) FROM nav_cameras"))).scalar():
        for lat, lon, speed, source in OSM_SEED:
            await db.execute(text("INSERT INTO nav_cameras (latitude, longitude, max_speed, source, created_at) VALUES (:la, :lo, :s, :src, :t)"),
                             {"la": lat, "lo": lon, "s": speed, "src": source, "t": _now()})
        await db.commit()
    _ready.add(key)


def _row(r) -> dict:
    return {"id": r.id, "latitude": r.latitude, "longitude": r.longitude, "max_speed": r.max_speed, "note": r.note or ""}


async def listing(db) -> list[dict]:
    await ensure_tables(db)
    return [_row(r) for r in (await db.execute(text("SELECT id, latitude, longitude, max_speed, note FROM nav_cameras ORDER BY id"))).all()]


async def add(db, latitude: float, longitude: float, max_speed: Optional[int], note: str) -> dict:
    await ensure_tables(db)
    res = await db.execute(text("INSERT INTO nav_cameras (latitude, longitude, max_speed, source, note, created_at) "
                                "VALUES (:la, :lo, :s, 'owner', :n, :t) RETURNING id"),
                           {"la": latitude, "lo": longitude, "s": max_speed, "n": " ".join(note.split())[:140], "t": _now()})
    new_id = res.scalar()
    await db.commit()
    return {"id": new_id, "latitude": latitude, "longitude": longitude, "max_speed": max_speed, "note": " ".join(note.split())[:140]}


async def remove(db, camera_id: int) -> bool:
    await ensure_tables(db)
    res = await db.execute(text("DELETE FROM nav_cameras WHERE id = :i"), {"i": camera_id})
    await db.commit()
    return bool(res.rowcount)
