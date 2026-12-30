"""The installed app's manifest. While the New Year decoration is on it names the holiday icons, afterwards the usual ones.

Phones ask for this file when the app is opened, so the hat comes and goes by itself. Android replaces an icon without
asking only when the picture has barely changed: a holiday icon has to stay within 10% of the usual one.
iPhones keep the icon they were installed with, so their icon (apple-touch-icon in index.html) never wears the hat.
"""
from __future__ import annotations

import json
import logging

from services import seasonal

logger = logging.getLogger(__name__)
_holiday = False  # the last known answer: a database hiccup must not change icons on phones


def with_icons(manifest: str, holiday: bool) -> str:
    data = json.loads(manifest)
    if holiday:
        for icon in data["icons"]:
            icon["src"] = icon["src"].replace("-v4.png", "-ny.png")
    return json.dumps(data, ensure_ascii=False)


async def current(manifest: str) -> str:
    global _holiday
    from core.database import db_manager

    try:
        async with db_manager.async_session_maker() as db:
            _holiday = seasonal.is_on(await seasonal.get_settings(db))
    except Exception:
        logger.warning("Season is unknown, app icons stay as they were", exc_info=True)
    return with_icons(manifest, _holiday)
