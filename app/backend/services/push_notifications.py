"""Native FCM and standards-based Web Push delivery helpers."""

from __future__ import annotations

import logging
import os
import asyncio
import json
from typing import Any

import httpx
from core.deploy_safety import external_side_effects_allowed

logger = logging.getLogger(__name__)

FCM_LEGACY_URL = "https://fcm.googleapis.com/fcm/send"


def native_push_enabled() -> bool:
    return external_side_effects_allowed() and bool(os.environ.get("FCM_SERVER_KEY", "").strip())


def web_push_enabled() -> bool:
    return external_side_effects_allowed() and bool(
        (os.environ.get("VAPID_PUBLIC_KEY") or os.environ.get("WEB_PUSH_PUBLIC_KEY", "")).strip()
        and (os.environ.get("VAPID_PRIVATE_KEY") or os.environ.get("WEB_PUSH_PRIVATE_KEY", "")).strip()
    )


def push_enabled() -> bool:
    return native_push_enabled() or web_push_enabled()


def web_push_public_key() -> str:
    return (os.environ.get("VAPID_PUBLIC_KEY") or os.environ.get("WEB_PUSH_PUBLIC_KEY", "")).strip() if web_push_enabled() else ""


async def send_push_to_token(
    token: str,
    *,
    title: str,
    body: str,
    data: dict[str, str] | None = None,
) -> bool:
    """Send a push notification to a single device token via FCM legacy HTTP API."""
    if not external_side_effects_allowed():
        logger.info("Push side effects disabled. Skipping notification.")
        return False
    server_key = os.environ.get("FCM_SERVER_KEY", "").strip()
    if not server_key:
        logger.debug("FCM_SERVER_KEY not set — push skipped")
        return False

    payload: dict[str, Any] = {
        "to": token,
        "notification": {"title": title, "body": body},
        "priority": "high",
    }
    if data:
        payload["data"] = data

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                FCM_LEGACY_URL,
                json=payload,
                headers={
                    "Authorization": f"key={server_key}",
                    "Content-Type": "application/json",
                },
            )
        if resp.status_code == 200:
            result = resp.json()
            if result.get("failure", 0):
                logger.warning("FCM delivery failure: %s", result)
                return False
            return True
        logger.warning("FCM HTTP %s: %s", resp.status_code, resp.text[:200])
    except Exception as exc:
        logger.warning("FCM send failed: %s", exc)
    return False


async def send_web_push_subscription(
    subscription: dict[str, Any],
    *,
    title: str,
    body: str,
    data: dict[str, str] | None = None,
) -> tuple[bool, bool]:
    """Return (delivered, expired). Expired endpoints should be deactivated."""
    if not web_push_enabled():
        return False, False
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        logger.error("pywebpush is not installed — Web Push skipped")
        return False, False
    try:
        payload = json.dumps({"title": title, "body": body, "data": data or {}}, ensure_ascii=False)
        contact = (os.environ.get('VAPID_SUBJECT') or os.environ.get("WEB_PUSH_CONTACT", "mailto:admin@sortirovka24.kz")).strip()

        def _send() -> None:
            webpush(
                subscription_info=subscription,
                data=payload,
                vapid_private_key=(os.environ.get('VAPID_PRIVATE_KEY') or os.environ['WEB_PUSH_PRIVATE_KEY']).strip(),
                vapid_claims={"sub": contact},
                ttl=86400,
                headers={"Urgency": "high"},   # otherwise a sleeping Android holds the message back to save the battery
            )

        await asyncio.to_thread(_send)
        return True, False
    except WebPushException as exc:
        status_code = getattr(getattr(exc, "response", None), "status_code", None)
        expired = status_code in {404, 410}
        logger.warning("Web Push delivery failed (status=%s)", status_code)
        return False, expired
    except Exception as exc:
        logger.warning("Web Push send failed (%s)", type(exc).__name__)
        return False, False
