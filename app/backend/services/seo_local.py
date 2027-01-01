"""What search engines read about the district: news articles, directory topics, outages, «сегодня», and the RSS feed."""
from __future__ import annotations

import html
from datetime import datetime
from email.utils import format_datetime
from typing import Any
from xml.sax.saxutils import escape as xml_escape

from sqlalchemy import select

from core.database import db_manager
from models.partner_profiles import PartnerShowcase
from services import instructions, local_pages, today, useful
from services.module_settings import is_module_enabled
from services.seo_renderer import LOGO_IMAGE, SITE_NAME, SITE_URL, SeoPage, _absolute_image, _facts, _link, _sitemap_date

ORGANIZATION = {"@type": "Organization", "name": SITE_NAME, "url": f"{SITE_URL}/", "logo": {"@type": "ImageObject", "url": LOGO_IMAGE}}
NEWS_ON_HOME = 8
RELATED = 5
RSS_ITEMS = 30
KARAGANDA = {"@type": "PostalAddress", "addressLocality": "Караганда", "addressCountry": "KZ"}

OUTAGES = ("/otklyucheniya", "Отключение света и воды на Сортировке, Караганда — сегодня | Сортировка 24",
           "Плановые отключения света, воды и тепла на Сортировке в Караганде: улицы, даты и время, телефоны аварийных служб.",
           "Отключения света и воды на Сортировке")
TODAY = ("/segodnya", "Сортировка сегодня: погода, отключения, события | Сортировка 24",
         "Что важно на Сортировке сегодня: погода, отключения света и воды, события, аптеки и телефоны служб.", "Сортировка сегодня")


def _esc(value: Any) -> str:
    return html.escape(str(value or "").strip())


def _list(title: str, lines: list[str]) -> str:
    items = "".join(f"<li>{_esc(line)}</li>" for line in lines)
    return f"<h2>{_esc(title)}</h2><ul>{items}</ul>" if items else ""


def _links(title: str, pairs: list[tuple[str, str]]) -> str:
    items = "".join(f'<li><a href="{html.escape(path, quote=True)}">{_esc(name)}</a></li>' for path, name in pairs)
    return f"<h2>{_esc(title)}</h2><ul>{items}</ul>" if items else ""


def _news_links(title: str, cards: list[dict]) -> str:
    return _links(title, [(f"/useful/{c['slug']}", c["title"]) for c in cards])


def _trail(*steps: tuple[str, str]) -> dict[str, Any]:
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": n, "name": name, "item": SITE_URL + path} for n, (path, name) in enumerate((("/", "Главная"), *steps), 1)]}


# ── News ──

def related(cards: list[dict], card: dict) -> list[dict]:
    """Of the same topic first, then the newest."""
    others = [c for c in cards if c["slug"] != card["slug"]]
    return sorted(others, key=lambda c: c.get("topic") != card.get("topic"))[:RELATED]


def fill_news(page: SeoPage, card: dict, others: list[dict]) -> None:
    published = card.get("published_at") or card.get("created_at") or ""
    paragraphs = [p.strip() for p in (card.get("body") or "").split("\n\n") if p.strip()]
    program = [f"{p.get('time', '')} — {p.get('title', '')}" for p in card.get("program") or []]
    page.og_type = "article"
    page.body = (
        "<article>" + (f"<p><strong>Отменено.</strong> {_esc(card['cancelled_note'])}</p>" if card.get("cancelled_note") else "")
        + f'<p><time datetime="{_esc(published)}">{_esc(_human_date(published))}</time></p>'
        + _facts([("Место", card.get("place")), ("Маршрут", card.get("route")), ("Адреса", card.get("addresses"))])
        + "".join(f"<p>{_esc(p)}</p>" for p in paragraphs)
        + _list("Программа", program) + _list("Главное", card.get("changes") or []) + _list("Что делать", card.get("actions") or [])
        + "</article>" + _news_links("Читайте также", others)
    )
    article = {"@context": "https://schema.org", "@type": "NewsArticle", "headline": card["title"][:110], "description": page.description,
               "image": [page.image], "datePublished": published, "dateModified": card.get("edited_at") or published, "inLanguage": "ru",
               "mainEntityOfPage": page.canonical, "author": ORGANIZATION, "publisher": ORGANIZATION}
    page.schemas = [article, _trail(("/useful", "Новости"), (page.path, card["title"]))]
    if card.get("video_url"):
        page.schemas.append({"@context": "https://schema.org", "@type": "VideoObject", "name": card["title"], "description": page.description,
                             "thumbnailUrl": [page.image], "uploadDate": published, "contentUrl": _absolute_url(card["video_url"])})
    if card.get("event_at"):
        page.schemas.append({"@context": "https://schema.org", "@type": "Event", "name": card["title"], "description": page.description, "image": [page.image],
                             "startDate": card["event_at"], "eventStatus": f"https://schema.org/Event{'Cancelled' if card.get('cancelled_note') else 'Scheduled'}",
                             "location": {"@type": "Place", "name": card.get("place") or "Сортировка, Караганда", "address": KARAGANDA}})


def _absolute_url(value: str) -> str:
    return SITE_URL + value if value.startswith("/") else value


MONTHS = ("января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря")


def _human_date(value: str) -> str:
    try:
        day = datetime.fromisoformat(value).astimezone(today.ZONE)
    except ValueError:
        return ""
    return f"{day.day} {MONTHS[day.month - 1]} {day.year}"


# ── Directory ──

def _place_html(place: dict) -> str:
    return f"<article><h3>{_esc(place['name'])}</h3>" + _facts([("Адрес", place["address"]), ("Телефон", place["phone"]), ("Часы работы", place["hours"])]) + "</article>"


def _place_schema(place: dict, kind: str) -> dict[str, Any]:
    found = {"@type": kind, "name": place["name"], "address": {**KARAGANDA, "streetAddress": place["address"].removeprefix("Караганда, ")}}
    return {**found, **({"telephone": place["phone_link"]} if place["phone_link"] else {}), **({"url": place["website"]} if place["website"] else {})}


def _topic_links(slugs, title: str = "Разделы справочника") -> str:
    return _links(title, [(f"/directory/{x['slug']}", x["name"]) for x in local_pages.links(slugs)])


async def section_body(db, path: str, disabled: set[str]) -> str:
    """Real content for the pages that React fills later: the home page, the directory and the map."""
    places = {} if "directory" in disabled else await local_pages.places_by_topic(db)
    if path == "/":
        more = [("/otklyucheniya", "Отключения света и воды"), ("/shops", "Магазины района"), ("/map", "Карта Сортировки"), ("/partners", "Компании района"), ("/useful", "Все новости")]
        return (_news_links("Новости Сортировки", (await useful.listing(db))[:NEWS_ON_HOME]) + _topic_links(places, "Справочник Сортировки")
                + _links("Полезное", [x for x in more if not (x[0] == "/map" and "directory" in disabled) and not (x[0] in ("/shops", "/partners") and "business" in disabled)]))
    return _topic_links(places) + "".join(
        f"<section><h2>{_esc(local_pages.TOPICS[slug].heading)}</h2>" + "".join(_place_html(p) for p in found) + "</section>" for slug, found in places.items())


def _closed(path: str, status: int) -> SeoPage:
    return SeoPage("Страница не найдена | Сортировка 24", "Такой страницы нет.", path, "Страница не найдена", "Откройте справочник или главную страницу.",
                   robots="noindex, follow", status_code=status)


async def build_page(path: str) -> SeoPage:
    if not db_manager.async_session_maker:
        return _closed(path, 200)
    try:
        async with db_manager.async_session_maker() as db:
            if path == "/otklyucheniya":
                return await _outages_page(db)
            if path == "/segodnya":
                return await _today_page(db)
            return await _topic_page(db, path)
    except Exception:  # the database is away: the page opens, but is not indexed half-empty
        return _closed(path, 200)


async def _topic_page(db, path: str) -> SeoPage:
    data = await local_pages.topic_page(db, path.removeprefix("/directory/")) if await is_module_enabled(db, "directory") else None
    if data is None:
        return _closed(path, 404)
    phones = "адреса, телефоны, часы работы"
    page = SeoPage(f"{data['heading']}, Караганда: {phones} | Сортировка 24", data["intro"], path, data["heading"], data["intro"])
    page.body = ("".join(_place_html(p) for p in data["places"]) + f"<p>Контакты проверены {_esc(_human_date(data['checked_at'] + 'T12:00:00+05:00'))}.</p>"
                 + _topic_links([x["slug"] for x in data["topics"]], "Другие разделы"))
    kind = local_pages.TOPICS[data["slug"]].schema
    page.schemas = [{"@context": "https://schema.org", "@type": "ItemList", "name": data["heading"], "numberOfItems": len(data["places"]),
                     "itemListElement": [{"@type": "ListItem", "position": n, "item": _place_schema(p, kind)} for n, p in enumerate(data["places"], 1)]},
                    _trail(("/directory", "Справочник"), (path, data["name"]))]
    return page


# ── Outages and «сегодня» ──

def _page_of(meta: tuple[str, str, str, str]) -> SeoPage:
    path, title, description, heading = meta
    return SeoPage(title, description, path, heading, description, schemas=[_trail((path, heading))])


def _services(places: list[dict]) -> str:
    return "<section><h2>Куда звонить</h2>" + "".join(_place_html(p) for p in places) + "</section>" if places else ""


async def _outages_page(db) -> SeoPage:
    data = await today.outages_page(db)
    page = _page_of(OUTAGES)
    page.body = ((_news_links("Сегодня и завтра", data["now"]) or "<h2>Сегодня и завтра</h2><p>Мы не знаем об объявленных плановых отключениях. Если света или воды нет, звоните в аварийную службу.</p>")
                 + _services(data["services"]) + _news_links("Прошедшие отключения", data["past"]))
    return page


async def _today_page(db) -> SeoPage:
    data = await today.page(db)
    page = _page_of(TODAY)
    weather = data["weather"]
    page.body = ((f"<h2>Погода</h2><p>Сейчас {weather['temp']}°, {_esc(weather['words'])}, ощущается как {weather['feels']}°.</p>" if weather else "")
                 + _news_links("Отключения", data["outages"]) + _news_links("События", data["events"]) + _news_links("Сейчас действует", data["valid"])
                 + _news_links("Новости", data["fresh"]) + _services(data["services"]))
    if not today.IS_PUBLIC:
        page.robots = "noindex, nofollow"
    return page


# ── For robots ──

async def sitemap_urls() -> dict[str, str | None]:
    urls: dict[str, str | None] = {"/useful": None, "/otklyucheniya": None, "/instructions": None}
    urls.update({f"/instructions/{i['slug']}": None for i in instructions.listing()})
    if today.IS_PUBLIC:
        urls["/segodnya"] = None
    if not db_manager.async_session_maker:
        return urls
    try:
        async with db_manager.async_session_maker() as db:
            cards = await useful.listing(db, limit=useful.FEED_MAX)
            urls.update({f"/useful/{c['slug']}": _sitemap_date(c.get("edited_at") or c.get("published_at") or c.get("created_at")) for c in cards})
            urls["/useful"] = max((d for p, d in urls.items() if p.startswith("/useful/") and d), default=None)
            urls.update({f"/directory/{slug}": max(p["checked_at"] for p in places) for slug, places in (await local_pages.places_by_topic(db)).items()})
            urls.update({f"/shop/{slug}": None for slug in await _open_shops(db)})
    except Exception:
        pass  # the rest of the sitemap is still true
    return urls


async def _open_shops(db) -> list[str]:
    from services import partner_shop
    slugs = (await db.execute(select(PartnerShowcase.slug).where(PartnerShowcase.published.is_(True)))).scalars().all()
    found = []
    for slug in slugs:
        try:
            if (await partner_shop.storefront(db, slug))["products"]:
                found.append(slug)
        except Exception:  # no shop or it is closed
            continue
    return found


async def build_rss() -> str:
    cards: list[dict] = []
    if db_manager.async_session_maker:
        async with db_manager.async_session_maker() as db:
            cards = await useful.listing(db, limit=RSS_ITEMS)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'
            f"<title>Новости Сортировки — {SITE_NAME}</title><link>{SITE_URL}/useful</link><description>Новости района Сортировка в Караганде</description><language>ru</language>"
            f'<atom:link href="{SITE_URL}/rss.xml" rel="self" type="application/rss+xml"/>' + "".join(_rss_item(c) for c in cards) + "</channel></rss>\n")


def _rss_item(card: dict) -> str:
    url = xml_escape(f"{SITE_URL}/useful/{card['slug']}")
    published = datetime.fromisoformat(card.get("published_at") or card["created_at"])
    image = card.get("image_url")
    kind = "image/png" if str(image).endswith(".png") else "image/jpeg"
    enclosure = f'<enclosure url="{xml_escape(_absolute_image(image))}" type="{kind}" length="0"/>' if image else ""
    return (f"<item><title>{xml_escape(card['title'])}</title><link>{url}</link><guid>{url}</guid><pubDate>{format_datetime(published)}</pubDate>"
            f"<description>{xml_escape(card.get('summary') or '')}</description>{enclosure}</item>")
