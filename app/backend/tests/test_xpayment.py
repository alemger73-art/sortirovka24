import hashlib
import hmac
import json

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from services import kaspi_payments, xpayment


@pytest.fixture(autouse=True)
def _keys(monkeypatch):
    monkeypatch.setenv("XPAYMENT_MODE", "test")
    monkeypatch.setenv("XPAYMENT_TEST_KEY", "xapi_test_k")
    monkeypatch.setenv("XPAYMENT_WEBHOOK_SECRET", "s3cret")
    kaspi_payments._handlers.clear()
    yield
    kaspi_payments._handlers.clear()


def test_sandbox_uses_the_test_cashbox_and_live_needs_its_own():
    assert xpayment.account() == xpayment.Account("xapi_test_k", "test", False)


def test_live_without_a_cashbox_is_not_set_up(monkeypatch):
    monkeypatch.setenv("XPAYMENT_MODE", "live")
    monkeypatch.setenv("XPAYMENT_API_KEY", "xapi_k")
    monkeypatch.setenv("XPAYMENT_DEVICE_NAME", "")
    assert xpayment.account() is None and not xpayment.enabled()


@pytest.mark.parametrize("typed", ["8 707 123 45 67", "+7 (707) 123-45-67", "77071234567"])
def test_phone_is_written_the_kaspi_way(typed):
    assert xpayment.kaspi_phone(typed) == "+77071234567"


def test_a_city_number_is_refused():
    with pytest.raises(xpayment.XPaymentError):
        xpayment.kaspi_phone("8 7212 41 00 00")


def test_signature_is_plain_hex_hmac_of_the_raw_body():
    raw = b'{"event":"payment.completed"}'
    good = hmac.new(b"s3cret", raw, hashlib.sha256).hexdigest()
    assert xpayment.valid_signature(raw, good)
    assert not xpayment.valid_signature(raw, "sha256=" + good)
    assert not xpayment.valid_signature(raw + b" ", good)


@pytest.fixture
async def db_session(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'pay.db'}")
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        yield session
    await engine.dispose()


@pytest.mark.asyncio
async def test_a_paid_order_is_handed_to_its_module_once(db_session, monkeypatch):
    paid = []

    async def handler(db, order_id, payment):
        paid.append((order_id, payment["status"]))

    async def read_back(payment_id):
        return {"payment_id": payment_id, "merchant_order_id": "dam:1123", "amount": 7000, "status": "COMPLETED",
                "environment": "sandbox"}

    kaspi_payments.on_final("dam", handler)
    monkeypatch.setattr(xpayment, "get", read_back)
    event = {"event": "payment.completed", "delivery_id": "d-1", "payment_id": "p-1", "merchant_order_id": "dam:1123"}
    assert await kaspi_payments.handle_webhook(db_session, event) == "dam COMPLETED"
    assert await kaspi_payments.handle_webhook(db_session, event) == "duplicate"     # xPayment's retry
    assert paid == [("1123", "COMPLETED")]
    assert (await kaspi_payments.latest(db_session, "dam:1123"))["status"] == "COMPLETED"
