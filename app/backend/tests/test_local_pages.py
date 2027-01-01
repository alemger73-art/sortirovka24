"""District pages: topics of the directory, outages, «сегодня», and what search engines get from them."""
import json
from datetime import datetime, timezone
from xml.etree import ElementTree

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from core.database import Base, get_db
from models.auth import User  # noqa: F401
from models.directory_entries import Directory_entries
from models.food_settings import Food_settings
from models.food_shifts import FoodShift  # noqa: F401
from models.logistics import CourierProfile, LogisticsTask  # noqa: F401
from routers import local
from services import indexnow, seo_local, seo_renderer, today, useful

NOW = datetime(2027, 1, 5, 4, 0, tzinfo=timezone.utc)  # 09:00 in Karaganda


def place(name, category, **extra):
    row = {"entry_name": name, "category": category, "address": "Караганда, ул. Победы, 61", "phone": "+77212470190", "opening_hours": "Ежедневно 09:00–19:00",
           "source_url": "https://example.kz/x", "verified_at": "2026-10-09", "is_published": True}
    return Directory_entries(**{**row, **extra})


def news(**extra):
    return {"title": "Новость", "summary": "Коротко", "changes": ["Пункт"], "actions": [], "phones": [], **extra}


@pytest.fixture
async def env(monkeypatch):
    engine = create_async_engine('sqlite+aiosqlite:///:memory:')
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as db:
        db.add_all([
            place("Авиценна", "Аптеки"), place("ФармИмпульс", "Аптеки", opening_hours="Круглосуточно", phone="8 800 080 78 78"),
            place("Без проверки", "Аптеки", verified_at=""), place("Черновик", "Аптеки", is_published=False),
            place("Одна почта", "Почта"), place("Водоканал", "Коммунальные службы"), place("Вывоз", "Вывоз мусора"),
            Food_settings(setting_key="working_hours", setting_value="12:00 – 22:00"),
            Food_settings(setting_key="hours_by_date", setting_value=json.dumps([{"from": "2027-01-05", "to": "2027-01-05", "hours": "15:00 – 22:00"}])),
        ])
        await db.commit()
        for slug, card in {
            "svet-zavtra": news(title="Завтра отключат свет", topic="utilities", valid_from="2027-01-06", addresses="Лермонтова"),
            "svet-segodnya": news(title="Сегодня отключат свет", topic="utilities", valid_from="2027-01-05", valid_until="2027-01-05"),
            "svet-vchera": news(title="Вчера отключали", topic="utilities", valid_from="2027-01-04"),
            "svet-otmena": news(title="Отменили", topic="utilities", valid_from="2027-01-05", cancelled_note="Работы перенесли"),
            "tarif": news(title="Тариф", topic="utilities"),
            "koncert": news(title="Концерт", topic="events", event_at="2027-01-05T13:00:00+00:00", place="ДКЖ", video_url="/useful/k.mp4", body="Абзац <b>раз</b>\n\nАбзац два"),
            "koncert-proshel": news(title="Прошёл", topic="events", event_at="2027-01-05T02:00:00+00:00"),
            "con": news(title="ЦОНы закрыты", topic="useful", valid_from="2026-12-31", valid_until="2027-01-09"),
        }.items():
            await useful.save(db, slug, card, True)

    async def no_forecast():
        return None
    monkeypatch.setattr(today, "forecast", no_forecast)
    monkeypatch.setattr(seo_renderer.db_manager, "async_session_maker", maker)

    async def database():
        async with maker() as db:
            yield db
    app = FastAPI()
    app.include_router(local.router)
    app.dependency_overrides[get_db] = database
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as client:
        yield client, maker
    await engine.dispose()


async def test_topic_shows_only_checked_contacts(env):
    client, _ = env
    topics = [t["slug"] for t in (await client.get("/api/v1/local/topics")).json()["items"]]
    assert topics == ["apteki", "zhkh"]  # a single post office is not worth a page
    page = (await client.get("/api/v1/local/topics/apteki")).json()
    assert [p["name"] for p in page["places"]] == ["Авиценна", "ФармИмпульс"]
    assert page["places"][1]["always_open"] and page["places"][1]["phone_link"] == "+78000807878"
    assert (await client.get("/api/v1/local/topics/pochta")).status_code == 404


async def test_outages_are_sorted_by_day_and_cancelled_ones_are_left_out(env):
    _, maker = env
    async with maker() as db:
        data = await today.outages_page(db, NOW)
    assert [(c["slug"], c["when"]) for c in data["now"]] == [("svet-segodnya", "today"), ("svet-zavtra", "tomorrow")]
    assert [c["slug"] for c in data["past"]] == ["svet-vchera"]
    assert [p["name"] for p in data["services"]] == ["Водоканал", "Вывоз"]


async def test_today_repeats_nothing_and_knows_the_hours_of_the_date(env):
    _, maker = env
    async with maker() as db:
        data = await today.page(db, NOW)
    assert [c["slug"] for c in data["events"]] == ["koncert"] and [c["slug"] for c in data["valid"]] == ["con"]
    assert not {"svet-segodnya", "koncert", "con"} & {c["slug"] for c in data["fresh"]}
    assert data["kitchen"] == "15:00–22:00" and [p["name"] for p in data["open_now"]] == ["ФармИмпульс"]


def test_forecast_is_read_in_words():
    raw = {"current": {"temperature_2m": -7.6, "apparent_temperature": -12.2, "weather_code": 71},
           "daily": {"time": ["2027-01-05", "2027-01-06"], "temperature_2m_min": [-17.4, -9], "temperature_2m_max": [-6, -3], "wind_gusts_10m_max": [11.2, 8], "weather_code": [3, 0]}}
    data = today.read_forecast(raw)
    assert (data["temp"], data["feels"], data["words"]) == (-8, -12, "снег")
    assert data["days"][0] == {"date": "2027-01-05", "min": -17, "max": -6, "wind": 11, "words": "облачно"} and data["days"][1]["words"] == "ясно"


async def test_news_page_for_search_engines(env):
    page = await seo_renderer.build_seo_page("/useful/koncert")
    kinds = [s["@type"] for s in page.schemas]
    assert kinds == ["NewsArticle", "BreadcrumbList", "VideoObject", "Event"] and page.og_type == "article"
    assert page.schemas[0]["datePublished"] and page.schemas[2]["contentUrl"] == "https://www.sortirovka24.kz/useful/k.mp4"
    assert "Абзац &lt;b&gt;раз" in page.body and "Абзац два" in page.body and "/useful/koncert-proshel" in page.body and 'href="/useful/koncert"' not in page.body


async def test_topic_outages_and_directory_have_readable_content(env):
    topic = await seo_renderer.build_seo_page("/directory/apteki")
    assert topic.status_code == 200 and topic.robots.startswith("index") and "Авиценна" in topic.body and "Без проверки" not in topic.body
    assert topic.schemas[0]["itemListElement"][0]["item"]["@type"] == "Pharmacy"
    assert (await seo_renderer.build_seo_page("/directory/net-takogo")).status_code == 404
    assert "Водоканал" in (await seo_renderer.build_seo_page("/otklyucheniya")).body
    assert "Авиценна" in (await seo_renderer.build_seo_page("/directory")).body
    home = (await seo_renderer.build_seo_page("/")).body
    assert "/directory/apteki" in home and "/useful/con" in home


async def test_today_is_hidden_from_search_until_opened(env, monkeypatch):
    assert (await seo_renderer.build_seo_page("/segodnya")).robots.startswith("noindex")
    assert "/segodnya" not in await seo_renderer.build_sitemap_xml()
    monkeypatch.setattr(today, "IS_PUBLIC", True)
    assert (await seo_renderer.build_seo_page("/segodnya")).robots.startswith("index")
    assert "/segodnya" in await seo_renderer.build_sitemap_xml()


async def test_sitemap_and_rss_list_the_news(env):
    sitemap = await seo_renderer.build_sitemap_xml()
    ElementTree.fromstring(sitemap)
    for path in ("/useful/koncert", "/directory/apteki", "/otklyucheniya", "/instructions"):
        assert f"https://www.sortirovka24.kz{path}</loc>" in sitemap
    feed = ElementTree.fromstring(await seo_local.build_rss())
    assert len(feed.findall("./channel/item")) == 8 and feed.find("./channel/item/pubDate").text


async def test_notice_is_sent_from_the_live_site_only(monkeypatch):
    sent = []

    class Client:
        def __init__(self, **_): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *_): return None

        async def post(self, url, json):
            sent.append(json)
            return type("Answer", (), {"status_code": 202})()
    monkeypatch.setattr(indexnow.httpx, "AsyncClient", Client)
    monkeypatch.setenv("ENVIRONMENT", "test")
    assert not await indexnow.submit(["/useful/x"]) and not sent
    monkeypatch.setenv("ENVIRONMENT", "production")
    assert await indexnow.submit(["/useful/x"])
    assert sent[0]["urlList"] == ["https://www.sortirovka24.kz/useful/x"] and sent[0]["keyLocation"].endswith(f"/{indexnow.KEY}.txt")
