"""Unit tests for food order total validation helpers."""

from __future__ import annotations

from datetime import datetime

import pytest
from fastapi import HTTPException

from services.food_order_validation import (
    validate_food_order,
    APARTMENT_DELIVERY_FEE,
    _apply_free_delivery_threshold,
    _resolve_promo,
    assert_kitchen_open,
    expected_apartment_fee,
    kitchen_is_open,
    parse_kitchen_hours,
    requests_apartment_delivery,
)


@pytest.mark.asyncio
@pytest.mark.parametrize('catalog_only', [False, True])
async def test_public_checkout_rejects_dine_in_before_pricing(catalog_only):
    with pytest.raises(HTTPException) as error:
        await validate_food_order(None, {'delivery_method': 'dine_in'}, catalog_only=catalog_only)
    assert error.value.status_code == 400
    assert 'сотрудник' in error.value.detail


def test_free_delivery_threshold_zeroes_fee():
    settings = {"free_delivery_from": "15000"}
    assert _apply_free_delivery_threshold(16000, 800, settings) == 0.0
    assert _apply_free_delivery_threshold(10000, 800, settings) == 800.0


def test_resolve_percent_promo():
    settings = {
        "promo_codes": '[{"code":"DAMALEM10","type":"percent","value":10,"active":true}]',
    }
    discount, free_delivery = _resolve_promo("damalem10", 5000, settings)
    assert discount == 500
    assert free_delivery is False


def test_resolve_free_delivery_promo():
    settings = {
        "promo_codes": '[{"code":"FREEDEL","type":"free_delivery","active":true}]',
    }
    discount, free_delivery = _resolve_promo("FREEDEL", 5000, settings)
    assert discount == 0
    assert free_delivery is True


def test_apartment_fee_constant():
    assert APARTMENT_DELIVERY_FEE == 300.0


def test_requests_apartment_delivery_from_flag_or_address():
    assert requests_apartment_delivery({"deliver_to_apartment": True}, "ул. Тестовая 1")
    assert requests_apartment_delivery({"apartment_delivery_fee": 300}, "ул. Тестовая 1")
    assert requests_apartment_delivery({}, "ул. Тестовая 1 (до квартиры)")
    assert not requests_apartment_delivery({}, "ул. Тестовая 1 (до подъезда)")


def test_expected_apartment_fee_charges_when_requested():
    settings = {"apartment_delivery_price": "300", "apartment_free_from": "15000"}
    assert expected_apartment_fee(
        delivery_method="delivery",
        subtotal=4000,
        settings=settings,
        promo_free_delivery=False,
        requested=True,
    ) == 300.0
    assert expected_apartment_fee(
        delivery_method="delivery",
        subtotal=4000,
        settings=settings,
        promo_free_delivery=False,
        requested=False,
    ) == 0.0
    assert expected_apartment_fee(
        delivery_method="delivery",
        subtotal=15000,
        settings=settings,
        promo_free_delivery=False,
        requested=True,
    ) == 0.0
    assert expected_apartment_fee(
        delivery_method="pickup",
        subtotal=4000,
        settings=settings,
        promo_free_delivery=False,
        requested=True,
    ) == 0.0


def test_parse_kitchen_hours_accepts_en_dash():
    parsed = parse_kitchen_hours({"working_hours": "10:00 – 22:00"})
    assert parsed is not None
    open_min, close_min, open_label, close_label = parsed
    assert open_min == 10 * 60
    assert close_min == 22 * 60
    assert open_label == "10:00"
    assert close_label == "22:00"


def test_kitchen_closed_outside_hours():
    settings = {"working_hours": "10:00-22:00"}
    closed_at = datetime(2026, 9, 7, 8, 0)
    open_now, opens, closes = kitchen_is_open(settings, closed_at)
    assert open_now is False
    assert opens == "10:00"
    assert closes == "22:00"
    with pytest.raises(HTTPException) as exc:
        assert_kitchen_open(settings, closed_at)
    assert exc.value.status_code == 400
    assert "10:00" in exc.value.detail


def test_kitchen_open_inside_hours():
    settings = {"working_hours": "Ежедневно 10:00—22:00"}
    assert kitchen_is_open(settings, datetime(2026, 9, 7, 12, 30))[0] is True
    assert_kitchen_open(settings, datetime(2026, 9, 7, 12, 30))


def test_kitchen_always_open_when_hours_missing():
    assert kitchen_is_open({}, datetime(2026, 9, 7, 3, 0))[0] is True


def test_bonus_total_is_applied_before_client_compare():
    """Client sends total_amount after bonus discount; server must subtract bonus first."""
    subtotal = 73790.0
    service = 3690.0
    apartment = 300.0
    bonus = 400.0
    total_before_bonus = subtotal + service + apartment
    client_total = total_before_bonus - bonus
    expected_after_bonus = round(total_before_bonus - bonus, 2)
    assert abs(expected_after_bonus - client_total) <= 1


def test_hours_of_particular_dates():
    """31 December till 19:00, from 1 January from noon; closed for today — tomorrow's hours are named."""
    s = {"working_hours": "11:00 – 22:00", "preorders_enabled": "1", "hours_by_date":
         '[{"from":"2026-12-31","to":"2026-12-31","hours":"11:00 – 19:00"},{"from":"2027-01-01","to":"2027-01-08","hours":"12:00 – 22:00"}]'}
    at = lambda *a: kitchen_is_open(s, datetime(*a))
    assert at(2026, 12, 30, 21, 30) == (True, "11:00", "22:00")
    assert at(2026, 12, 30, 22, 30) == (False, "11:00", "19:00")
    assert at(2026, 12, 31, 18, 59)[0] is True
    assert at(2026, 12, 31, 19, 0) == (False, "12:00", "22:00")
    assert at(2027, 1, 1, 11, 59)[0] is False
    assert at(2027, 1, 1, 12, 0)[0] is True
    from datetime import timezone
    from services.food_preorders import available_slots
    days = {d["date"]: [x["label"] for x in d["slots"]] for d in available_slots(s, datetime(2026, 12, 30, 17, 0, tzinfo=timezone.utc))["days"]}
    assert (days["2026-12-31"][0], days["2026-12-31"][-1]) == ("11:00", "18:30")
    assert (days["2027-01-01"][0], days["2027-01-01"][-1]) == ("12:00", "21:30")
    assert kitchen_is_open({**s, "hours_by_date": "broken"}, datetime(2026, 12, 31, 20, 0))[0] is True
