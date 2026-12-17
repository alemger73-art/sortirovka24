"""WhatsApp numbers of partner shops: each shop has its own WAHA server, linked to the shop's phone by QR.

The shop opens a secret link on a second screen and scans the live QR with its WhatsApp
(«Связанные устройства»). The link is derived from WAHA_API_KEY, so it needs no storage
and stops showing a QR once the number is linked.
"""

from __future__ import annotations

import hashlib
import hmac
import os
from typing import Optional

import httpx

SITE = "https://www.sortirovka24.kz"
SESSION = "default"
# shop slug -> env var with its WAHA address (one WAHA container per number)
GATEWAYS = {"raketa": "WAHA_RAKETA_URL"}
# the shops' own WhatsApp numbers: our other bots must never answer them (two bots would talk forever)
BOT_NUMBERS = {"+77475206180"}


def api_key() -> str:
    return os.getenv("WAHA_API_KEY", "").strip()


def gateway(slug: str) -> Optional[str]:
    env = GATEWAYS.get(slug)
    url = (os.getenv(env) or "").strip().rstrip("/") if env else ""
    return url or None


def link_token(slug: str) -> str:
    return hmac.new(api_key().encode(), f"shop-wa-link:{slug}".encode(), hashlib.sha256).hexdigest()[:24]


def link_ok(slug: str, token: str) -> bool:
    return bool(api_key()) and gateway(slug) is not None and hmac.compare_digest(token, link_token(slug))


def link_url(slug: str) -> str:
    return f"{SITE}/api/v1/shop-wa/{slug}/link/{link_token(slug)}"


def hook_ok(key: str) -> bool:
    return bool(api_key()) and hmac.compare_digest(key, api_key())


async def status(client: httpx.AsyncClient, slug: str) -> str:
    """WAHA session status: STARTING, SCAN_QR_CODE, WORKING, FAILED, STOPPED — or OFFLINE."""
    try:
        r = await client.get(f"{gateway(slug)}/api/sessions/{SESSION}", headers={"X-Api-Key": api_key()}, timeout=10)
        return str(r.json().get("status") or "OFFLINE") if r.status_code == 200 else "OFFLINE"
    except (httpx.HTTPError, ValueError):
        return "OFFLINE"


async def restart(client: httpx.AsyncClient, slug: str) -> None:
    """WAHA gives up after a few unscanned QR codes (FAILED): the open page starts a fresh round."""
    try:
        await client.post(f"{gateway(slug)}/api/sessions/{SESSION}/restart", headers={"X-Api-Key": api_key()}, timeout=30)
    except httpx.HTTPError:
        pass


async def qr_png(client: httpx.AsyncClient, slug: str) -> Optional[bytes]:
    try:
        r = await client.get(f"{gateway(slug)}/api/{SESSION}/auth/qr", params={"format": "image"},
                             headers={"X-Api-Key": api_key(), "Accept": "image/png"}, timeout=15)
    except httpx.HTTPError:
        return None
    return r.content if r.status_code == 200 and r.headers.get("content-type", "").startswith("image/") else None
