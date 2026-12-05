from unittest.mock import AsyncMock

import pytest

from services import gastronom_delivery


@pytest.mark.asyncio
async def test_geocode_ignores_remote_first_match(monkeypatch):
    remote = (49.1475092, 56.4753203)
    local = (49.8365, 73.0850)
    search = AsyncMock(side_effect=[remote, local])
    monkeypatch.setattr(gastronom_delivery, "_nominatim_search", search)

    result = await gastronom_delivery.geocode_address("Локомотивная 13")

    assert result == local
    assert search.await_count == 2


@pytest.mark.asyncio
async def test_geocode_returns_none_when_only_match_is_remote(monkeypatch):
    remote = (49.1475092, 56.4753203)
    monkeypatch.setattr(
        gastronom_delivery,
        "_nominatim_search",
        AsyncMock(return_value=remote),
    )

    result = await gastronom_delivery.geocode_address("Несуществующая 999")

    assert result is None


@pytest.fixture(autouse=True)
def _fresh_cache():
    gastronom_delivery._GEOCODE_CACHE.clear()
    yield
    gastronom_delivery._GEOCODE_CACHE.clear()


@pytest.mark.parametrize("typed, house", [
    ("Локомотивная 149-18", "Локомотивная 149"),
    ("Локомотивная 149, кв. 18", "Локомотивная 149"),
    ("ул. Ерубаева 12 квартира 40", "ул. Ерубаева 12"),
    ("Защитная 12а", "Защитная 12а"),
])
def test_the_flat_is_not_part_of_the_point(typed, house):
    assert gastronom_delivery._strip_apartment(typed) == house


def test_a_street_is_tried_in_the_forms_people_write_it():
    assert "Урановый 10, Караганда, Казахстан" in gastronom_delivery._geocode_query_variants("Уранова 10", "Караганда")
    assert "Мичурина" in gastronom_delivery._street_name_forms("Мичурина")


@pytest.mark.asyncio
async def test_the_flat_never_reaches_the_geocoder_and_answers_are_cached(monkeypatch):
    queries = []

    async def search(client, *, params, headers, near=None):
        queries.append(params.get("q") or params.get("street"))
        return (49.9794, 73.2186)

    monkeypatch.setattr(gastronom_delivery, "_nominatim_search", search)
    assert await gastronom_delivery.geocode_address("Локомотивная 149-18") == (49.9794, 73.2186)
    assert await gastronom_delivery.geocode_address("Локомотивная 149-18") == (49.9794, 73.2186)
    assert queries == ["Локомотивная 149"]


@pytest.mark.asyncio
async def test_the_match_nearest_the_store_wins_over_the_old_city_namesake():
    class Resp:
        def raise_for_status(self): pass
        def json(self): return [{"lat": "49.7988", "lon": "73.0428"}, {"lat": "49.9790", "lon": "73.2150"}]

    class Client:
        async def get(self, *a, **k): return Resp()

    point = await gastronom_delivery._nominatim_search(Client(), params={"q": "Защитная 12"}, headers={}, near=(49.9774, 73.2137))
    assert point == (49.9790, 73.2150)
