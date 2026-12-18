"""Shared pytest fixtures for backend tests.

The account router keeps login/SMS rate-limit counters in module-level
dictionaries. Without resetting them between tests, requests accumulate across
the whole pytest session and trip the per-IP SMS limit (429), causing unrelated
tests to fail. This autouse fixture isolates each test.
"""

import pytest


@pytest.fixture(autouse=True)
def _reset_account_rate_limiters():
    from routers import account_v2
    from services import wa_guard
    from utils import rate_limit

    wa_guard.reset()  # the WhatsApp number's send counters are process-wide too
    from services import news_agent
    news_agent.reset_owner_cache()  # the working group settings and recent owner notices too
    account_v2.LOGIN_ATTEMPTS.clear()
    account_v2.SMS_REQUEST_ATTEMPTS.clear()
    rate_limit._RATE_BUCKETS.clear()
    from routers import food_orders as food_orders_router

    food_orders_router._ORDER_RATE.clear()
    yield
    account_v2.LOGIN_ATTEMPTS.clear()
    account_v2.SMS_REQUEST_ATTEMPTS.clear()
    rate_limit._RATE_BUCKETS.clear()
    food_orders_router._ORDER_RATE.clear()


@pytest.fixture(autouse=True)
def _google_signup_for_legacy_tests(monkeypatch, request):
    """Production closes new Google sign-ups; older tests exercise the full Google
    flow, so they run with it switched on. test_google_signup_closed checks the default."""
    if "google_signup_closed" not in request.node.name:
        monkeypatch.setenv("GOOGLE_SIGNUP_ENABLED", "1")


@pytest.fixture(autouse=True)
def _customer_password_login_for_legacy_tests(monkeypatch, request):
    """Production allows password login only for staff; older tests sign customers in
    with a password as a shortcut. test_customer_password_login_closed checks the default."""
    if "customer_password_login_closed" not in request.node.name:
        monkeypatch.setenv("CUSTOMER_PASSWORD_LOGIN", "1")


@pytest.fixture(autouse=True)
def _couriers_and_invoices_for_legacy_tests(monkeypatch, request):
    """Production runs DÄM ALEM orders the simple way: no couriers, no Kaspi/Halyk invoices. Older tests exercise
    the courier and invoice flows that can be switched back on, so they run with both on.
    Tests named «simple_flow» check the default."""
    if "simple_flow" not in request.node.name:
        monkeypatch.setenv("DAM_COURIERS", "on")
        monkeypatch.setenv("DAM_BANK_INVOICE", "manual")


@pytest.fixture(autouse=True)
def _no_new_year_gift_for_legacy_tests(monkeypatch, request):
    """Production gives every account the New Year gift; older tests count the 300 welcome credit
    alone, so they run with the gift off. Tests named «new_year_gift» check it on."""
    if "new_year_gift" not in request.node.name:
        from services import registration_bonus
        monkeypatch.setattr(registration_bonus, "GIFT_ON", False)
