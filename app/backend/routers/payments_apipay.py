"""Kaspi payments: ApiPay for «Поднять» (services/paid_boost.py) and xPayment for orders (services/kaspi_payments.py)."""
import json
import logging

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from services import apipay, kaspi_payments, paid_boost, xpayment

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/payments", tags=["payments"])


@router.get("/boost-price")
async def boost_price():
    """`paid` is false while Kaspi payments are not switched on: «Поднять» is free then."""
    return {"paid": paid_boost.paid(), "price": paid_boost.price(), "days": paid_boost.BOOST_DAYS}


@router.post("/apipay/webhook")
async def apipay_webhook(request: Request, signature: str | None = Header(default=None, alias="X-Webhook-Signature"),
                         db: AsyncSession = Depends(get_db)):
    raw = await request.body()
    if not apipay.valid_signature(raw, signature):
        raise HTTPException(401, "bad signature")
    try:
        payload = json.loads(raw)
    except ValueError as exc:
        raise HTTPException(400, "bad json") from exc
    if payload.get("is_sandbox") and not paid_boost.sandbox_allowed():
        return {"ok": True, "result": "sandbox ignored"}
    result = await paid_boost.handle_webhook(db, payload)
    logger.info("[ApiPay] webhook %s → %s", (payload.get("invoice") or {}).get("external_order_id"), result)
    return {"ok": True, "result": result}


@router.post("/xpayment/webhook")
async def xpayment_webhook(request: Request, signature: str | None = Header(default=None, alias="X-xPayment-Signature"),
                           db: AsyncSession = Depends(get_db)):
    raw = await request.body()
    if not xpayment.valid_signature(raw, signature):
        raise HTTPException(401, "bad signature")
    try:
        event = json.loads(raw)
    except ValueError as exc:
        raise HTTPException(400, "bad json") from exc
    try:
        result = await kaspi_payments.handle_webhook(db, event)
    except xpayment.XPaymentError as exc:   # the payment could not be read back: a 5xx makes xPayment retry
        logger.warning("[xPayment] webhook %s: %s", event.get("payment_id"), exc.code)
        raise HTTPException(503, "payment not readable yet") from exc
    logger.info("[xPayment] %s %s → %s", event.get("event"), event.get("merchant_order_id"), result)
    return {"ok": True, "result": result}
