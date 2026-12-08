"""«Курьер на месте»: one WhatsApp message to the client from the official DÄM ALEM number.

The courier presses «Я подъехал» at the till; the till asks the site, the site sends the approved template
(a business may write first only with a template Meta approved). One message per order: pressing again
within REPEAT_AFTER_S does not write to the client a second time.
"""

from __future__ import annotations

import logging
import time

import httpx

from core.deploy_safety import external_side_effects_allowed
from services.whatsapp_ai_bot.config import get_whatsapp_config

logger = logging.getLogger(__name__)

TEMPLATE = "dam_courier_arrived"
LANGUAGE = "ru"
REPEAT_AFTER_S = 10 * 60
_sent: dict[int, float] = {}   # order number -> when the client was written to


class NotSent(Exception):
    """The message did not go out; the text is for the courier."""


def wa_number(phone: str) -> str | None:
    """A Kazakh mobile number as WhatsApp wants it (77011234567), or None."""
    digits = "".join(c for c in phone or "" if c.isdigit())
    if len(digits) == 11 and digits[0] in "78":
        digits = digits[1:]
    mobile = len(digits) == 10 and digits[0] == "7" and digits[1] in "04567"   # 70x, 74x–77x; 72x is a city line
    return "7" + digits if mobile else None


def _payload(to: str, number: int) -> dict:
    return {"messaging_product": "whatsapp", "to": to, "type": "template",
            "template": {"name": TEMPLATE, "language": {"code": LANGUAGE},
                         "components": [{"type": "body", "parameters": [{"type": "text", "text": str(number)}]}]}}


async def courier_arrived(phone: str, number: int) -> bool:
    """Writes to the client. True — sent now, False — already sent for this order a moment ago."""
    to = wa_number(phone)
    if to is None:
        raise NotSent("У клиента не мобильный номер — позвоните")
    if time.time() - _sent.get(number, 0) < REPEAT_AFTER_S:
        return False
    cfg = get_whatsapp_config()
    if not (external_side_effects_allowed() and cfg.access_token and cfg.phone_number_id):
        raise NotSent("WhatsApp не подключён — позвоните клиенту")
    url = f"{cfg.graph_base_url.rstrip('/')}/{cfg.api_version.lstrip('/')}/{cfg.phone_number_id}/messages"
    try:
        async with httpx.AsyncClient(timeout=12) as client:
            r = await client.post(url, json=_payload(to, number), headers={"Authorization": f"Bearer {cfg.access_token}"})
    except httpx.HTTPError as exc:
        logger.warning("[CourierArrived] order %s: %s", number, type(exc).__name__)
        raise NotSent("WhatsApp не ответил — позвоните клиенту") from exc
    if r.status_code >= 400:
        code = ((r.json() if r.headers.get("content-type", "").startswith("application/json") else {}).get("error") or {}).get("code")
        logger.warning("[CourierArrived] order %s: status %s code %s", number, r.status_code, code)
        raise NotSent("Сообщение не ушло — позвоните клиенту")
    _sent[number] = time.time()
    for old in [n for n, at in _sent.items() if time.time() - at > REPEAT_AFTER_S]:
        _sent.pop(old, None)
    return True
