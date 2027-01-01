"""Directory topics as pages of their own: /directory/apteki, /directory/zhkh …

People search for «аптека Сортировка Караганда», not for a directory. Each topic gathers the checked contacts of the
public directory under one address that a search engine can read and a resident can open straight from the results.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date
from typing import Any, Optional

from sqlalchemy import select

from models.directory_entries import Directory_entries

MIN_ENTRIES = 2
"""A topic with a single contact is not worth a page."""

HTTPS = re.compile(r"https://[^\s@]+")
ROUND_THE_CLOCK = re.compile(r"круглосуточно|24\s*/\s*7", re.IGNORECASE)


@dataclass(frozen=True)
class Topic:
    name: str            # a chip: «Аптеки»
    heading: str
    intro: str
    categories: tuple[str, ...]
    schema: str          # schema.org type of a place


TOPICS: dict[str, Topic] = {
    "apteki": Topic("Аптеки", "Аптеки на Сортировке", "Адреса, телефоны и часы работы аптек района Сортировка в Караганде.", ("Аптеки",), "Pharmacy"),
    "polikliniki": Topic("Поликлиники и анализы", "Поликлиники и анализы на Сортировке", "Взрослая и детская поликлиники, регистратура и сдача анализов рядом с домом. Если плохо прямо сейчас, звоните 103.", ("Медицина",), "MedicalClinic"),
    "zhkh": Topic("Вода, свет, тепло", "Аварийные службы Сортировки: вода, свет, тепло, мусор", "Куда звонить на Сортировке, если нет воды, света или отопления, течёт канализация или не вывезли мусор.", ("Коммунальные службы", "Вывоз мусора"), "LocalBusiness"),
    "policiya": Topic("Полиция", "Полиция на Сортировке", "Отдел и участковые пункты полиции района Сортировка. Если нужна срочная помощь, звоните 102.", ("Полиция",), "PoliceStation"),
    "shkoly": Topic("Школы", "Школы и колледжи Сортировки", "Адреса и телефоны школ и колледжей района Сортировка в Караганде.", ("Образование",), "School"),
    "detskie-sady": Topic("Детские сады", "Детские сады на Сортировке", "Адреса и телефоны детских садов района Сортировка в Караганде.", ("Детские сады",), "Preschool"),
    "sekcii": Topic("Секции и кружки", "Секции, кружки и досуг на Сортировке", "Куда отдать ребёнка и где провести время: секции, кружки и дом культуры района.", ("Детский досуг и спорт", "Культура и досуг"), "LocalBusiness"),
    "con": Topic("ЦОН и госуслуги", "ЦОН и госуслуги на Сортировке", "Где на Сортировке получить документы и государственные услуги.", ("Государственные услуги",), "GovernmentOffice"),
    "akimat": Topic("Акимат", "Акимат района: телефоны и приём", "Телефоны и адреса акимата района, куда обращаться по дорогам, дворам и освещению.", ("Акимат района",), "GovernmentOffice"),
    "pochta": Topic("Почта", "Почта на Сортировке", "Отделения Qazpost в районе Сортировка: адреса и телефоны.", ("Почта",), "PostOffice"),
    "internet": Topic("Интернет и ТВ", "Интернет и телевидение на Сортировке", "Провайдеры, которые работают в районе Сортировка, и телефоны поддержки.", ("Интернет и телевидение",), "LocalBusiness"),
}


def is_ready(row: Any, today: Optional[date] = None) -> bool:
    """The same rule as the directory on the site: a name, a source, a date of the check and a way to get in touch."""
    try:
        checked = date.fromisoformat((row.verified_at or "")[:10])
    except ValueError:
        return False
    reachable = (row.phone or "").strip() or HTTPS.fullmatch(row.website or "") or row.latitude is not None
    return bool(row.is_published is not False and (row.entry_name or "").strip() and HTTPS.fullmatch(row.source_url or "")
                and checked <= (today or date.today()) and reachable)


def phone_link(value: str) -> str:
    digits = re.sub(r"\D", "", value or "")
    if len(digits) == 11 and digits.startswith("8"):
        digits = "7" + digits[1:]
    return ("+" if len(digits) > 10 else "") + digits


def _place(row: Any) -> dict[str, Any]:
    hours = (row.opening_hours or "").strip()
    return {
        "id": row.id, "name": row.entry_name.strip(), "category": row.category, "address": (row.address or "").strip(),
        "phone": (row.phone or "").strip(), "phone_link": phone_link(row.phone or ""), "hours": hours,
        "always_open": bool(ROUND_THE_CLOCK.search(hours)), "website": row.website if HTTPS.fullmatch(row.website or "") else "",
        "on_map": row.latitude is not None and row.longitude is not None, "checked_at": row.verified_at[:10],
    }


async def places_by_topic(db) -> dict[str, list[dict[str, Any]]]:
    rows = (await db.execute(select(Directory_entries).order_by(Directory_entries.sort_order, Directory_entries.id))).scalars().all()
    ready = [_place(row) for row in rows if is_ready(row)]
    found = {slug: [p for p in ready if p["category"] in topic.categories] for slug, topic in TOPICS.items()}
    return {slug: places for slug, places in found.items() if len(places) >= MIN_ENTRIES}


def links(slugs) -> list[dict[str, str]]:
    return [{"slug": slug, "name": TOPICS[slug].name} for slug in TOPICS if slug in slugs]


async def topic_page(db, slug: str) -> Optional[dict[str, Any]]:
    found = await places_by_topic(db)
    if slug not in found:
        return None
    topic, places = TOPICS[slug], found[slug]
    return {"slug": slug, "name": topic.name, "heading": topic.heading, "intro": topic.intro, "places": places,
            "checked_at": max(p["checked_at"] for p in places), "topics": [x for x in links(found) if x["slug"] != slug]}
