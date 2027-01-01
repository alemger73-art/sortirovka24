"""IndexNow: tells Yandex and Bing at once that a page is new or has changed (Google reads the sitemap instead).

The key is public by design: it lies on the site at /<key>.txt and only proves that a notice comes from the site itself.
"""
from __future__ import annotations

import hashlib
import logging

import httpx

from core.deploy_safety import environment_name

logger = logging.getLogger(__name__)

SITE_URL = "https://www.sortirovka24.kz"
KEY = hashlib.sha256(f"indexnow {SITE_URL}".encode()).hexdigest()[:32]
ENDPOINT = "https://yandex.com/indexnow"


async def submit(paths: list[str]) -> bool:
    """True when the notice is accepted. A failure never stops the publication."""
    if not paths or environment_name() != "production":
        return False
    try:
        async with httpx.AsyncClient(timeout=6) as client:
            answer = await client.post(ENDPOINT, json={"host": SITE_URL.removeprefix("https://"), "key": KEY, "keyLocation": f"{SITE_URL}/{KEY}.txt",
                                                       "urlList": [SITE_URL + path for path in paths]})
        if answer.status_code in (200, 202):
            return True
        logger.warning("IndexNow answered %s", answer.status_code)
    except httpx.HTTPError as exc:
        logger.warning("IndexNow is not available: %s", exc)
    return False
