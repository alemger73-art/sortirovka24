"""«Сортировка сегодня»: one page for the morning — outages, the weather, what is on and what is open.

Nothing is written for it by hand: it is put together from the published news, the directory and the kitchen's hours.
"""
from __future__ import annotations

import logging
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any, Optional

import httpx
from sqlalchemy import select

from models.food_settings import Food_settings
from services import local_pages, useful
from services.food_order_validation import parse_kitchen_hours, settings_on

logger = logging.getLogger(__name__)

IS_PUBLIC = False
"""Until the owner has seen the page it opens by its link only: no menu, no search engines."""

ZONE = timezone(timedelta(hours=5))  # Karaganda; old servers still know the city by UTC+6
SORTIROVKA = {"latitude": 49.9774, "longitude": 73.2137}
FORECAST_TTL = 1800
WEATHER_WORDS = ((0, "ясно"), (3, "облачно"), (48, "туман"), (57, "морось"), (67, "дождь"), (77, "снег"), (82, "ливень"), (86, "снегопад"), (99, "гроза"))

_forecast: dict[str, Any] = {"at": 0.0, "data": None}


def words_for(code: int) -> str:
    return next((words for limit, words in WEATHER_WORDS if code <= limit), "облачно")


def read_forecast(raw: dict[str, Any]) -> dict[str, Any]:
    now, daily = raw["current"], raw["daily"]
    days = [{"date": daily["time"][i], "min": round(daily["temperature_2m_min"][i]), "max": round(daily["temperature_2m_max"][i]),
             "wind": round(daily["wind_gusts_10m_max"][i]), "words": words_for(daily["weather_code"][i])} for i in range(2)]
    return {"temp": round(now["temperature_2m"]), "feels": round(now["apparent_temperature"]), "words": words_for(now["weather_code"]), "days": days}


async def forecast() -> Optional[dict[str, Any]]:
    if _forecast["data"] and time.monotonic() - _forecast["at"] < FORECAST_TTL:
        return _forecast["data"]
    try:
        async with httpx.AsyncClient(timeout=6) as client:
            answer = await client.get("https://api.open-meteo.com/v1/forecast", params={
                **SORTIROVKA, "timezone": "Asia/Almaty", "forecast_days": 2, "wind_speed_unit": "ms",
                "current": "temperature_2m,apparent_temperature,weather_code",
                "daily": "temperature_2m_min,temperature_2m_max,wind_gusts_10m_max,weather_code"})
            answer.raise_for_status()
            _forecast.update(at=time.monotonic(), data=read_forecast(answer.json()))
    except Exception as exc:  # the page lives without the weather
        logger.warning("Forecast is not available: %s", exc)
    return _forecast["data"]


def _day(value: Any) -> Optional[date]:
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def outages(cards: list[dict], today: date) -> list[dict]:
    """Planned work of today and tomorrow; the nearest first."""
    found = []
    for card in cards:
        start, end = _day(card.get("valid_from")), _day(card.get("valid_until"))
        if card.get("topic") != "utilities" or card.get("cancelled_note") or not start:
            continue
        if start <= today + timedelta(days=1) and (end or start) >= today:
            found.append({**useful.teaser(card), "when": "today" if start <= today else "tomorrow"})
    return sorted(found, key=lambda c: c["valid_from"])


def past_outages(cards: list[dict], today: date) -> list[dict]:
    return [useful.teaser(c) for c in cards if c.get("topic") == "utilities" and (_day(c.get("valid_until")) or _day(c.get("valid_from")) or today) < today][:10]


def events(cards: list[dict], now: datetime) -> list[dict]:
    """What starts today or tomorrow and is still ahead."""
    found = []
    for card in cards:
        try:
            at = datetime.fromisoformat(card.get("event_at") or "")
        except ValueError:
            continue
        if not card.get("cancelled_note") and now <= at and at.astimezone(ZONE).date() <= now.astimezone(ZONE).date() + timedelta(days=1):
            found.append({**useful.teaser(card), "event_at": card["event_at"]})
    return sorted(found, key=lambda c: c["event_at"])


def still_true(cards: list[dict], today: date, skip: set[str]) -> list[dict]:
    """Memos with a term that covers today."""
    return [useful.teaser(c) for c in cards if c["slug"] not in skip and c.get("topic") != "utilities" and not c.get("cancelled_note")
            and _day(c.get("valid_from")) and _day(c.get("valid_from")) <= today and (_day(c.get("valid_until")) or date.min) >= today]


async def kitchen_hours(db, today: date) -> str:
    """The same rule as at the checkout: the hours of this very date, else the usual ones."""
    rows = (await db.execute(select(Food_settings).where(Food_settings.setting_key.in_(("working_hours", "hours_by_date", "kitchen_open", "kitchen_close"))))).scalars().all()
    parsed = parse_kitchen_hours(settings_on({r.setting_key: r.setting_value or "" for r in rows}, today))
    return f"{parsed[2]}–{parsed[3]}" if parsed else ""


async def outages_page(db, now: Optional[datetime] = None) -> dict[str, Any]:
    """«Отключения света и воды»: what is planned, whom to call and what there has been."""
    today = (now or datetime.now(timezone.utc)).astimezone(ZONE).date()
    cards = await useful.listing(db, limit=useful.FEED_MAX)
    places = await local_pages.places_by_topic(db)
    return {"date": today.isoformat(), "now": outages(cards, today), "past": past_outages(cards, today), "services": places.get("zhkh", [])}


async def page(db, now: Optional[datetime] = None) -> dict[str, Any]:
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(ZONE).date()
    cards = await useful.listing(db, limit=useful.FEED_MAX)
    off, soon = outages(cards, today), events(cards, now)
    shown = {c["slug"] for c in (*off, *soon)}
    valid = still_true(cards, today, shown)
    shown |= {c["slug"] for c in valid}
    places = await local_pages.places_by_topic(db)
    return {
        "date": today.isoformat(), "public": IS_PUBLIC, "weather": await forecast(), "outages": off, "events": soon, "valid": valid[:4],
        "fresh": [useful.teaser(c) for c in cards if c["slug"] not in shown][:5],
        "kitchen": await kitchen_hours(db, today),
        "open_now": [p for p in places.get("apteki", []) if p["always_open"]],
        "services": places.get("zhkh", [])[:6],
    }
