import pytest

from services import gastronom_delivery, local_geocoder
from services.local_geocoder import AddressIndex, parse_overpass, street_key

ROWS = [
    ("Урановый переулок", "10", 49.9605, 73.2185),
    ("Урановый переулок", "12", 49.9606, 73.2190),
    ("Локомотивная улица", "139", 49.9780, 73.2180),
    ("Локомотивная улица", "159", 49.9800, 73.2200),
    ("Локомотивная улица", "150", 49.9700, 73.2100),
    ("улица Жекибаева", "", 49.9750, 73.2150),
    ("улица Жекибаева", "", 49.9770, 73.2170),
]


@pytest.mark.parametrize("typed", ["Урановый переулок", "пер. Урановый", "Уранова", "Урановая", "ул.Уранова"])
def test_one_key_for_every_way_people_write_a_street(typed):
    assert street_key(typed) == street_key("Урановый переулок")


def test_a_known_house_is_found_and_a_missing_one_sits_between_its_neighbours():
    index = AddressIndex(ROWS)
    assert index.find("Уранова", "10") == (49.9605, 73.2185)
    lat, lng = index.find("Локомотивная", "149")          # odd side: halfway between 139 and 159, not near 150
    assert lat == pytest.approx(49.9790) and lng == pytest.approx(73.2190)
    assert index.find("Жекибаева", "129") == pytest.approx((49.9760, 73.2160))   # no houses known: the street's middle
    assert index.find("Защитная", "12") is None


def test_overpass_answer_becomes_rows():
    payload = {"elements": [
        {"type": "way", "center": {"lat": 49.96, "lon": 73.21}, "tags": {"addr:street": "Урановый переулок", "addr:housenumber": "10"}},
        {"type": "way", "center": {"lat": 49.97, "lon": 73.22}, "tags": {"highway": "residential", "name": "Локомотивная улица"}},
        {"type": "node", "lat": 49.98, "lon": 73.23, "tags": {"amenity": "bench"}},
    ]}
    assert parse_overpass(payload) == [("Урановый переулок", "10", 49.96, 73.21), ("Локомотивная улица", "", 49.97, 73.22)]


@pytest.mark.asyncio
async def test_the_local_copy_answers_before_the_public_geocoder(monkeypatch):
    gastronom_delivery._GEOCODE_CACHE.clear()
    monkeypatch.setattr(local_geocoder, "_index", AddressIndex(ROWS))

    async def public(*a, **k):
        raise AssertionError("the public geocoder must not be asked")

    monkeypatch.setattr(gastronom_delivery, "_nominatim_search", public)
    assert await gastronom_delivery.geocode_address("Уранова 10") == (49.9605, 73.2185)
    assert await gastronom_delivery.geocode_address("Локомотивная 149-18") == pytest.approx((49.9790, 73.2190))
    gastronom_delivery._GEOCODE_CACHE.clear()
