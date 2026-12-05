"""xPayment.kz: Kaspi Pay through a limited «cashier» — an invoice to the payer's phone or a payment link,
the outcome comes back as a signed webhook (https://xpayment.kz/docs, API v2).

Money goes straight to the merchant's Kaspi account. Keys live only in the server environment:
- XPAYMENT_MODE — "test" (sandbox, the default) or "live";
- XPAYMENT_TEST_KEY — sandbox key (xapi_test_…), cashbox "test";
- XPAYMENT_API_KEY + XPAYMENT_DEVICE_NAME — live key and the cashbox's «Имя для API»;
- XPAYMENT_WEBHOOK_SECRET — HMAC-SHA256 secret of the webhook subscription.
The webhook body carries no amount or status: the payment is always read back by its id.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import os
import re
from dataclasses import dataclass
from typing import Any, Optional

import httpx

logger = logging.getLogger(__name__)

BASE_URL = "https://api.xpayment.kz/v2"
TIMEOUT_S = 15
PAID = "COMPLETED"
FINAL = {"COMPLETED", "CANCELLED", "EXPIRED", "FAILED", "REFUNDED", "PARTIALLY_REFUNDED"}
WAITING = {"PENDING", "WAITING_FOR_PAYER", "QR_TOKEN_CREATED"}


class XPaymentError(Exception):
    """The request failed; the message is safe to show the payer, `code` is xPayment's error code."""

    def __init__(self, message: str, code: str = ""):
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class Account:
    key: str
    device_name: str
    live: bool


def account() -> Optional[Account]:
    """The key and cashbox of the current mode, or None while xPayment is not set up."""
    live = os.getenv("XPAYMENT_MODE", "test").strip().lower() == "live"
    key = os.getenv("XPAYMENT_API_KEY" if live else "XPAYMENT_TEST_KEY", "").strip()
    device = os.getenv("XPAYMENT_DEVICE_NAME", "").strip() if live else "test"
    return Account(key, device, live) if key and device else None


def enabled() -> bool:
    return account() is not None and bool(os.getenv("XPAYMENT_WEBHOOK_SECRET", "").strip())


def kaspi_phone(value: str) -> str:
    """+7XXXXXXXXXX: a Kazakh mobile number, the one the payer's Kaspi is opened with."""
    digits = re.sub(r"\D", "", value or "")[-10:]
    if len(digits) != 10 or digits[0] != "7" or digits[1] not in "04567":   # mobile 70x, 74x–77x; 72x is a city line
        raise XPaymentError("Нужен казахстанский номер телефона, на который открыт Kaspi")
    return "+7" + digits


_MESSAGES = {
    "KASPI_CLIENT_NOT_FOUND": "На этот номер нет Kaspi — проверьте номер",
    "DAILY_TX_LIMIT_REACHED": "Kaspi сегодня больше не принимает оплату через сайт — оплатите при получении",
    "MONTHLY_PAYMENT_LIMIT_REACHED": "Онлайн-оплата временно недоступна — оплатите при получении",
}


async def _call(method: str, path: str, *, body: Optional[dict] = None, idempotency: str = "") -> dict[str, Any]:
    acc = account()
    if acc is None:
        raise XPaymentError("Оплата через Kaspi пока не подключена", "NOT_CONFIGURED")
    headers = {"Authorization": f"Bearer {acc.key}", "Accept": "application/json"}
    if idempotency:
        headers["X-Idempotency-Key"] = idempotency
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_S) as client:
            response = await client.request(method, BASE_URL + path, json=body, headers=headers)
    except httpx.HTTPError as exc:
        raise XPaymentError("Kaspi сейчас не отвечает. Попробуйте через пару минут.", "NETWORK") from exc
    data = response.json() if response.headers.get("content-type", "").startswith("application/json") else {}
    if response.status_code >= 400:
        code = str(data.get("error") or response.status_code)
        logger.warning("[xPayment] %s %s refused: %s %s", method, path, code, data.get("message"))
        raise XPaymentError(_MESSAGES.get(code, "Не получилось выставить счёт в Kaspi. Попробуйте позже."), code)
    return data


async def invoice(*, phone: str, amount: int, order_id: str, comment: str = "") -> dict[str, Any]:
    """A Kaspi invoice in the payer's app (lives 23.5 h). The same order_id never makes a second invoice."""
    acc = account()
    body = {"device_name": acc.device_name if acc else "", "amount": int(amount), "payer_phone": kaspi_phone(phone),
            "merchant_order_id": order_id, "comment": comment[:60]}
    return await _call("POST", "/payments", body=body, idempotency=order_id)


async def link(*, amount: int, order_id: str) -> dict[str, Any]:
    """A Kaspi link or QR (`qr_token`, lives 5 min); a new link for the same order cancels the old one."""
    acc = account()
    body = {"device_name": acc.device_name if acc else "", "amount": int(amount), "merchant_order_id": order_id}
    return await _call("POST", "/payments/link", body=body)


async def get(payment_id: str) -> dict[str, Any]:
    return await _call("GET", f"/payments/{payment_id}")


async def cancel(payment_id: str) -> dict[str, Any]:
    return await _call("POST", f"/payments/{payment_id}/cancel")


async def refund(payment_id: str, amount: int, reason: str) -> dict[str, Any]:
    return await _call("POST", f"/payments/{payment_id}/refund", body={"amount": int(amount), "reason": reason[:200]})


def valid_signature(raw_body: bytes, signature: Optional[str]) -> bool:
    """X-xPayment-Signature: lowercase hex HMAC-SHA256 of the raw body, no prefix."""
    secret = os.getenv("XPAYMENT_WEBHOOK_SECRET", "").strip()
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.strip().lower())
