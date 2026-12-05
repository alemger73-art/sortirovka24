"""Kaspi payments of the site (through xPayment): one row per payment, the webhook's outcome, and who gets told.

A payment belongs to an order through `merchant_order_id`, written as "<kind>:<id>" — «dam:1123» for a DAM ALEM
order. A module that sells something registers what happens once its payment is final (`on_final`).
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Optional

from sqlalchemy import text

from services import xpayment

logger = logging.getLogger(__name__)

TABLE = "kaspi_payments"
DELIVERIES = "kaspi_payment_deliveries"
FinalHandler = Callable[[Any, str, dict[str, Any]], Awaitable[None]]   # (db, order id, payment)
_handlers: dict[str, FinalHandler] = {}
_ready: set[int] = set()


def on_final(kind: str, handler: FinalHandler) -> None:
    """Call `handler(db, order_id, payment)` once a payment of this kind is paid, expired, cancelled or failed."""
    _handlers[kind] = handler


def order_ref(kind: str, order_id: Any) -> str:
    return f"{kind}:{order_id}"


def _split(ref: str) -> tuple[str, str]:
    kind, _, order_id = (ref or "").partition(":")
    return kind, order_id


async def ensure_tables(db) -> None:
    key = id(getattr(db, "bind", None))
    if key in _ready:
        return
    await db.execute(text(f"CREATE TABLE IF NOT EXISTS {TABLE} (payment_id VARCHAR(64) PRIMARY KEY, order_ref VARCHAR(80) NOT NULL, "
                          "amount INTEGER NOT NULL, status VARCHAR(32) NOT NULL, environment VARCHAR(10) NOT NULL, "
                          "created_at VARCHAR(32) NOT NULL, updated_at VARCHAR(32) NOT NULL)"))
    await db.execute(text(f"CREATE INDEX IF NOT EXISTS ix_{TABLE}_order ON {TABLE} (order_ref)"))
    await db.execute(text(f"CREATE TABLE IF NOT EXISTS {DELIVERIES} (delivery_id VARCHAR(64) PRIMARY KEY, received_at VARCHAR(32) NOT NULL)"))
    await db.commit()
    _ready.add(key)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


async def save(db, payment: dict[str, Any]) -> None:
    """Insert or refresh the row from xPayment's payment object."""
    await ensure_tables(db)
    values = {"p": str(payment["payment_id"]), "r": str(payment.get("merchant_order_id") or ""),
              "a": int(round(float(payment.get("amount") or 0))), "s": str(payment.get("status") or ""),
              "e": str(payment.get("environment") or "live"), "t": _now()}
    updated = await db.execute(text(f"UPDATE {TABLE} SET status = :s, updated_at = :t WHERE payment_id = :p"), values)
    if not updated.rowcount:
        await db.execute(text(f"INSERT INTO {TABLE} (payment_id, order_ref, amount, status, environment, created_at, updated_at) "
                              "VALUES (:p, :r, :a, :s, :e, :t, :t)"), values)
    await db.commit()


async def latest(db, ref: str) -> Optional[dict[str, Any]]:
    await ensure_tables(db)
    row = (await db.execute(text(f"SELECT payment_id, amount, status, environment FROM {TABLE} WHERE order_ref = :r "
                                 "ORDER BY created_at DESC LIMIT 1"), {"r": ref})).mappings().first()
    return dict(row) if row else None


async def send_invoice(db, *, kind: str, order_id: Any, phone: str, amount: int, comment: str) -> dict[str, Any]:
    """A Kaspi invoice to the payer's phone for this order; saved, so the webhook can find its order."""
    payment = await xpayment.invoice(phone=phone, amount=amount, order_id=order_ref(kind, order_id), comment=comment)
    await save(db, payment)
    return payment


async def _first_delivery(db, delivery_id: str) -> bool:
    """False when this webhook delivery was already handled (xPayment retries up to 3 times)."""
    if not delivery_id:
        return True
    await ensure_tables(db)
    seen = await db.execute(text(f"SELECT 1 FROM {DELIVERIES} WHERE delivery_id = :d"), {"d": delivery_id})
    if seen.first():
        return False
    await db.execute(text(f"INSERT INTO {DELIVERIES} (delivery_id, received_at) VALUES (:d, :t)"), {"d": delivery_id, "t": _now()})
    await db.commit()
    return True


async def handle_webhook(db, event: dict[str, Any]) -> str:
    """Read the payment back (the event has no status), store it, and tell the order's module when it is final."""
    if not str(event.get("event") or "").startswith("payment."):
        return "ignored"
    if not await _first_delivery(db, str(event.get("delivery_id") or "")):
        return "duplicate"
    payment = await xpayment.get(str(event["payment_id"]))
    await save(db, payment)
    status = str(payment.get("status") or "")
    kind, order_id = _split(str(payment.get("merchant_order_id") or ""))
    handler = _handlers.get(kind)
    if status in xpayment.FINAL and handler and order_id:
        await handler(db, order_id, payment)
        return f"{kind} {status}"
    return status or "unknown"
