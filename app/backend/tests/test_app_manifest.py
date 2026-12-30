"""The holiday icon of the installed app: on only in season, close to the usual picture, never on iPhones."""
import asyncio
import json
from datetime import date
from pathlib import Path

import pytest

from services import app_manifest, seasonal

PUBLIC = Path(__file__).resolve().parents[2] / "frontend" / "public"
MANIFEST = (PUBLIC / "manifest.json").read_text(encoding="utf-8")
icons = lambda text: [i["src"] for i in json.loads(text)["icons"]]


@pytest.mark.parametrize("day,shown", [("2026-11-30", False), ("2026-12-01", True), ("2027-01-14", True), ("2027-01-15", False), ("2027-07-01", False)])
def test_season_by_karaganda_dates(day, shown):
    assert seasonal.is_on(seasonal.DEFAULTS, date.fromisoformat(day)) is shown
    assert seasonal.is_on({**seasonal.DEFAULTS, "enabled": False}, date.fromisoformat(day)) is False


def test_only_icons_change_and_files_exist():
    usual, holiday = app_manifest.with_icons(MANIFEST, False), app_manifest.with_icons(MANIFEST, True)
    assert json.loads(usual) == json.loads(MANIFEST)
    assert icons(usual) != icons(holiday) and all(src.endswith("-ny.png") for src in icons(holiday))
    assert all((PUBLIC / src.lstrip("/")).is_file() for src in icons(usual) + icons(holiday))
    assert {**json.loads(holiday), "icons": 0} == {**json.loads(usual), "icons": 0}
    assert "-ny.png" not in (PUBLIC.parent / "index.html").read_text(encoding="utf-8")


def test_holiday_icon_is_close_enough_to_be_replaced_silently():
    image = pytest.importorskip("PIL.Image")
    chops, stat = pytest.importorskip("PIL.ImageChops"), pytest.importorskip("PIL.ImageStat")
    for usual, holiday in zip(icons(MANIFEST), icons(app_manifest.with_icons(MANIFEST, True))):
        a, b = (image.open(PUBLIC / src.lstrip("/")).convert("RGB") for src in (usual, holiday))
        assert a.size == b.size
        mean = stat.Stat(chops.difference(a, b)).mean
        assert sum(mean) / 3 / 255 < 0.05


def test_database_failure_keeps_the_last_icons(monkeypatch):
    async def broken(db):
        raise RuntimeError("no database")

    monkeypatch.setattr(seasonal, "get_settings", broken)
    for known in (True, False):
        monkeypatch.setattr(app_manifest, "_holiday", known)
        assert ("-ny.png" in asyncio.run(app_manifest.current(MANIFEST))) is known
