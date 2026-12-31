"""«Новогодняя Сортировка» — contest of the district: yard, house, window/balcony, snowman and New Year pet.

Residents send 1–5 photos. The owner checks each entry in the admin panel before it is shown. During voting every
signed-in resident has one vote per nomination per day (sign-in is by phone number, so votes cannot be farmed
anonymously), which brings people back every day. Each day a resident voted is a ticket in the voters' prize draw,
held by the owner once voting is over. The owner marks the winners of each nomination; they get gifts.
Participants' names and phones are never public: only the title, the street and the photos are shown;
draw winners are shown as a first name and the last two digits of the phone.
Tables are created on first use (no migration), like toy_invites.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import text

KZ = timezone(timedelta(hours=5))
NOMINATIONS = ("yard", "house", "window", "snowman", "pet")
STATUSES = ("pending", "published", "rejected")
MAX_PHOTOS = 5
MAX_PHOTO_BYTES = 900_000
PHOTOS_PER_DAY = 40
PHOTO_KEY_RE = re.compile(r"^[a-f0-9]{16}$")

DEFAULTS: dict[str, Any] = {
    "enabled": True,
    "apply_from": "2026-12-01",
    "apply_to": "2026-12-20",
    "vote_from": "2026-12-21",
    "vote_to": "2026-12-27",
    "vote_close": "",   # «21:00» — the hour voting ends on its last day; empty — at midnight
    "prizes_ru": "1, 2 и 3 место в каждой номинации — новогодний подарок и грамота. Каждый участник получит благодарственное "
                 "письмо от Сортировка 24, «Сортировка Официал» и спонсоров.",
    "prizes_kz": "Әр номинацияда 1, 2 және 3 орын — жаңажылдық сыйлық пен мақтау грамотасы. Әр қатысушы Сортировка 24, "
                 "«Сортировка Официал» және демеушілерден алғыс хат алады.",
    "draw_ru": "Среди всех, кто голосовал, разыграем подарки от спонсоров. Каждый день голосования — ещё один билетик.",
    "draw_kz": "Дауыс бергендердің арасында демеушілерден сыйлықтар ойнатамыз. Дауыс берген әр күн — тағы бір билет.",
    "sponsors_ru": "",
    "sponsors_kz": "",
    "draw_count": 3,
}
TEXTS = ("prizes_ru", "prizes_kz", "draw_ru", "draw_kz", "sponsors_ru", "sponsors_kz")
PUBLIC_SETTINGS = ("apply_from", "apply_to", "vote_from", "vote_to", "vote_close") + TEXTS
_DATES = ("apply_from", "apply_to", "vote_from", "vote_to")
CLOCK_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
_ready: set[int] = set()


class ContestError(ValueError):
    """A resident's request that cannot be done; the message is shown to them as is."""


def now_iso() -> str:
    return datetime.now(KZ).isoformat(timespec="seconds")


def today() -> str:
    return datetime.now(KZ).date().isoformat()


async def ensure_tables(db) -> None:
    key = id(getattr(db, "bind", None))
    if key in _ready:
        return
    try:
        await _create_tables(db)
    except Exception:
        await db.rollback()  # two first requests at once: the other one created the tables
        await _create_tables(db)
    _ready.add(key)


async def _create_tables(db) -> None:
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    pk = "SERIAL PRIMARY KEY" if getattr(dialect, "name", "") == "postgresql" else "INTEGER PRIMARY KEY AUTOINCREMENT"
    await db.execute(text(
        f"CREATE TABLE IF NOT EXISTS contest_entries (id {pk}, user_id VARCHAR(64) NOT NULL, nomination VARCHAR(16) NOT NULL, "
        "title VARCHAR(80), street VARCHAR(80), about TEXT, photos TEXT, status VARCHAR(16), reason VARCHAR(200), "
        "place INTEGER, created_at VARCHAR(32), updated_at VARCHAR(32))"))
    await db.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS contest_entries_one ON contest_entries (user_id, nomination)"))
    await db.execute(text(
        f"CREATE TABLE IF NOT EXISTS contest_votes (id {pk}, user_id VARCHAR(64) NOT NULL, nomination VARCHAR(16) NOT NULL, "
        "entry_id INTEGER NOT NULL, day VARCHAR(10) NOT NULL, created_at VARCHAR(32))"))
    await db.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS contest_votes_daily ON contest_votes (user_id, nomination, day)"))
    await db.execute(text(
        f"CREATE TABLE IF NOT EXISTS contest_draw (id {pk}, user_id VARCHAR(64) NOT NULL, tickets INTEGER, created_at VARCHAR(32))"))
    await db.execute(text(
        "CREATE TABLE IF NOT EXISTS contest_photos (key VARCHAR(24) PRIMARY KEY, user_id VARCHAR(64), data TEXT, created_at VARCHAR(32))"))
    await db.execute(text("CREATE TABLE IF NOT EXISTS contest_settings (id INTEGER PRIMARY KEY, data TEXT NOT NULL)"))
    # Letters of thanks: `key` is the unguessable public link, `released_at` — when the participant may see it.
    await db.execute(text(
        "CREATE TABLE IF NOT EXISTS contest_letters (entry_id INTEGER PRIMARY KEY, key VARCHAR(24) NOT NULL UNIQUE, "
        "pdf TEXT NOT NULL, image TEXT NOT NULL, thumb TEXT NOT NULL, created_at VARCHAR(32), released_at VARCHAR(32))"))
    await db.commit()


def clock() -> str:
    return datetime.now(KZ).strftime("%H:%M")


# ---------------- settings and phase ----------------
def _valid_date(value: Any, fallback: str) -> str:
    try:
        return datetime.strptime(str(value), "%Y-%m-%d").strftime("%Y-%m-%d")
    except ValueError:
        return fallback


def clean_settings(raw: dict) -> dict:
    out = dict(DEFAULTS)
    if "enabled" in raw:
        out["enabled"] = bool(raw["enabled"])
    for key in _DATES:
        out[key] = _valid_date(raw.get(key, out[key]), DEFAULTS[key])
    if CLOCK_RE.match(str(raw.get("vote_close") or "")):
        out["vote_close"] = raw["vote_close"]
    for key in TEXTS:
        if isinstance(raw.get(key), str):
            value = raw[key].strip()[:600]
            out[key] = value if value or key.startswith("sponsors") else DEFAULTS[key]
    try:
        out["draw_count"] = min(max(int(raw.get("draw_count", out["draw_count"])), 1), 20)
    except (TypeError, ValueError):
        pass
    return out


def phase(s: dict, day: Optional[str] = None, at: Optional[str] = None) -> str:
    """off → soon → apply → (wait) → vote → results."""
    day = day or today()
    if not s["enabled"]:
        return "off"
    if day < s["apply_from"]:
        return "soon"
    if day <= s["apply_to"]:
        return "apply"
    if day < s["vote_from"]:
        return "wait"
    closed = day == s["vote_to"] and s["vote_close"] and (at or clock()) >= s["vote_close"]
    if day <= s["vote_to"] and not closed:
        return "vote"
    return "results"


async def get_settings(db) -> dict:
    await ensure_tables(db)
    row = (await db.execute(text("SELECT data FROM contest_settings WHERE id = 1"))).first()
    return clean_settings(json.loads(row[0]) if row else {})


async def save_settings(db, updates: dict) -> dict:
    merged = clean_settings({**(await get_settings(db)), **updates})
    for a, b in (("apply_from", "apply_to"), ("apply_to", "vote_from"), ("vote_from", "vote_to")):
        if merged[a] > merged[b]:
            raise ContestError("Даты идут не по порядку: приём заявок, потом голосование")
    data = json.dumps(merged, ensure_ascii=False)
    if not (await db.execute(text("UPDATE contest_settings SET data = :d WHERE id = 1"), {"d": data})).rowcount:
        await db.execute(text("INSERT INTO contest_settings (id, data) VALUES (1, :d)"), {"d": data})
    await db.commit()
    return merged


# ---------------- photos ----------------
def decode_photo(data_url: str) -> bytes:
    match = re.match(r"^data:image/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$", str(data_url or "").strip())
    if not match:
        raise ContestError("Пришлите фото (JPG или PNG)")
    raw = base64.b64decode(match.group(2), validate=True)
    if len(raw) > MAX_PHOTO_BYTES:
        raise ContestError("Фото слишком большое")
    if len(raw) < 1500:
        raise ContestError("Фото не читается — попробуйте другое")
    return raw


async def save_photo(db, user_id: str, data_url: str) -> str:
    raw = decode_photo(data_url)
    await ensure_tables(db)
    since = (datetime.now(KZ) - timedelta(days=1)).isoformat(timespec="seconds")
    count = (await db.execute(text("SELECT COUNT(*) FROM contest_photos WHERE user_id = :u AND created_at >= :s"),
                              {"u": user_id, "s": since})).scalar() or 0
    if count >= PHOTOS_PER_DAY:
        raise ContestError("Слишком много фото за сутки — попробуйте завтра")
    key = secrets.token_hex(8)
    await db.execute(text("INSERT INTO contest_photos (key, user_id, data, created_at) VALUES (:k, :u, :d, :t)"),
                     {"k": key, "u": user_id, "d": base64.b64encode(raw).decode(), "t": now_iso()})
    await db.commit()
    return key


async def photo_bytes(db, key: str) -> Optional[bytes]:
    if not PHOTO_KEY_RE.match(key or ""):
        return None
    await ensure_tables(db)
    value = (await db.execute(text("SELECT data FROM contest_photos WHERE key = :k"), {"k": key})).scalar()
    return base64.b64decode(value) if value else None


async def _own_photos(db, user_id: str, keys: list) -> list[str]:
    keys = [k for k in keys if isinstance(k, str) and PHOTO_KEY_RE.match(k)][:MAX_PHOTOS]
    if not keys:
        return []
    marks = ", ".join(f":k{i}" for i in range(len(keys)))
    found = {r[0] for r in (await db.execute(text(f"SELECT key FROM contest_photos WHERE user_id = :u AND key IN ({marks})"),
                                             {"u": user_id, **{f"k{i}": k for i, k in enumerate(keys)}})).all()}
    return [k for k in keys if k in found]


# ---------------- letters of thanks ----------------
async def save_letter(db, entry_id: int, pdf: bytes, image: bytes, thumb: bytes) -> str:
    """Store or replace the letter of an entry; the link stays the same when the letter is redrawn."""
    await ensure_tables(db)
    params = {"e": entry_id, "p": base64.b64encode(pdf).decode(), "i": base64.b64encode(image).decode(),
              "h": base64.b64encode(thumb).decode(), "t": now_iso()}
    key = (await db.execute(text("SELECT key FROM contest_letters WHERE entry_id = :e"), params)).scalar()
    if key:
        await db.execute(text("UPDATE contest_letters SET pdf = :p, image = :i, thumb = :h, created_at = :t WHERE entry_id = :e"), params)
    else:
        key = secrets.token_hex(8)
        await db.execute(text("INSERT INTO contest_letters (entry_id, key, pdf, image, thumb, created_at) VALUES (:e, :k, :p, :i, :h, :t)"),
                         {**params, "k": key})
    await db.commit()
    return key


async def letter_file(db, key: str, kind: str) -> Optional[bytes]:
    if kind not in ("pdf", "image", "thumb") or not PHOTO_KEY_RE.match(key or ""):
        return None
    await ensure_tables(db)
    value = (await db.execute(text(f"SELECT {kind} FROM contest_letters WHERE key = :k"), {"k": key})).scalar()
    return base64.b64decode(value) if value else None


async def _letters(db, where: str = "", params: Optional[dict] = None) -> list:
    """Letters of the entries and of the voters' draw winners: those are kept under minus their number in contest_draw."""
    await ensure_tables(db)
    return (await db.execute(text(
        "SELECT * FROM (SELECT l.key, l.released_at, e.id, e.user_id, e.title, e.nomination, e.place FROM contest_letters l "
        "JOIN contest_entries e ON e.id = l.entry_id UNION ALL "
        "SELECT l.key, l.released_at, l.entry_id, d.user_id, u.name, 'draw', NULL FROM contest_letters l "
        "JOIN contest_draw d ON d.id = -l.entry_id JOIN users u ON CAST(u.id AS VARCHAR(64)) = d.user_id) x "
        f"{where} ORDER BY id"), params or {})).all()


def letter_code(key: str) -> str:
    """Opens the PDF of a letter: everyone sees the picture, only the participant gets this code."""
    from core.auth import _get_jwt_secret_key
    return hmac.new(f"contest-letter|{_get_jwt_secret_key()}".encode(), key.encode(), hashlib.sha256).hexdigest()[:24]


def _letter(r, place: Optional[int] = None) -> dict:
    title = r.title or ""
    if r.nomination == "draw":
        title = title.split(" ")[0]                    # of a voter only the first name is shown
    return {"key": r.key, "title": title, "nomination": r.nomination, "place": place}


async def letters_by_key(db, key: str, user_id: Optional[str]) -> list[dict]:
    """The letter behind a link; its owner, signed in, also gets the other letters of theirs, all with the PDF."""
    if not PHOTO_KEY_RE.match(key or ""):
        return []
    found = await _letters(db, "WHERE key = :k", {"k": key})
    if not found or not user_id or found[0].user_id != user_id:
        return [_letter(r) for r in found]
    found += await _letters(db, "WHERE user_id = :u AND key <> :k", {"u": user_id, "k": key})
    return [_letter(r) | {"code": letter_code(r.key)} for r in found]


async def letters_gallery(db, preview: str = "") -> list[dict]:
    """All letters given out, winners first. `preview` — the key of any letter: the owner looks before they are given out."""
    rows = await _letters(db)
    if not any(r.key == preview for r in rows):
        rows = [r for r in rows if r.released_at]
    places: dict[int, Optional[int]] = {}
    if rows and phase(await get_settings(db)) == "results":
        places = {e["id"]: e["place"] for e in (await public_view(db, None))["entries"]}
    out = [_letter(r, places.get(r.id) if (places.get(r.id) or 99) <= 3 else None) for r in rows]
    return sorted(out, key=lambda x: x["place"] or 99)


# ---------------- entries ----------------
def _row(r) -> dict:
    return {"id": r.id, "user_id": r.user_id, "nomination": r.nomination, "title": r.title or "", "street": r.street or "",
            "about": r.about or "", "photos": json.loads(r.photos or "[]"), "status": r.status, "reason": r.reason or "",
            "place": r.place, "created_at": r.created_at}


async def _votes(db) -> dict[int, int]:
    rows = (await db.execute(text("SELECT entry_id, COUNT(*) FROM contest_votes GROUP BY entry_id"))).all()
    return {int(r[0]): int(r[1]) for r in rows}


async def submit(db, user_id: str, body: dict) -> dict:
    settings = await get_settings(db)
    if phase(settings) != "apply":
        raise ContestError("Приём заявок сейчас закрыт")
    nomination = body.get("nomination")
    if nomination not in NOMINATIONS:
        raise ContestError("Выберите номинацию")
    title = str(body.get("title") or "").strip()[:80]
    street = str(body.get("street") or "").strip()[:80]
    about = str(body.get("about") or "").strip()[:500]
    if len(title) < 3 or len(street) < 3:
        raise ContestError("Напишите название и улицу")
    photos = await _own_photos(db, user_id, list(body.get("photos") or []))
    if not photos:
        raise ContestError("Добавьте хотя бы одно фото")
    params = {"u": user_id, "n": nomination, "ti": title, "s": street, "a": about, "p": json.dumps(photos), "t": now_iso()}
    existing = (await db.execute(text("SELECT id, status FROM contest_entries WHERE user_id = :u AND nomination = :n"), params)).first()
    if existing and existing.status == "published":
        raise ContestError("Заявка уже опубликована — изменить её можно через администратора")
    if existing:
        await db.execute(text("UPDATE contest_entries SET title = :ti, street = :s, about = :a, photos = :p, status = 'pending', "
                              "reason = NULL, updated_at = :t WHERE id = :id"), {**params, "id": existing.id})
    else:
        await db.execute(text("INSERT INTO contest_entries (user_id, nomination, title, street, about, photos, status, created_at, updated_at) "
                              "VALUES (:u, :n, :ti, :s, :a, :p, 'pending', :t, :t)"), params)
    await db.commit()
    row = (await db.execute(text("SELECT * FROM contest_entries WHERE user_id = :u AND nomination = :n"), params)).first()
    return _row(row)


async def withdraw(db, user_id: str, entry_id: int) -> None:
    row = (await db.execute(text("SELECT id, status FROM contest_entries WHERE id = :id AND user_id = :u"),
                            {"id": entry_id, "u": user_id})).first()
    if not row:
        raise ContestError("Заявка не найдена")
    await db.execute(text("DELETE FROM contest_votes WHERE entry_id = :id"), {"id": entry_id})
    await db.execute(text("DELETE FROM contest_letters WHERE entry_id = :id"), {"id": entry_id})
    await db.execute(text("DELETE FROM contest_entries WHERE id = :id"), {"id": entry_id})
    await db.commit()


async def vote(db, user_id: str, entry_id: int) -> None:
    """One vote per nomination per day; till the day ends it may be moved to another entry, tomorrow there is a new one."""
    if phase(await get_settings(db)) != "vote":
        raise ContestError("Голосование сейчас закрыто")
    entry = (await db.execute(text("SELECT id, user_id, nomination, status FROM contest_entries WHERE id = :id"), {"id": entry_id})).first()
    if not entry or entry.status != "published":
        raise ContestError("Участник не найден")
    if entry.user_id == user_id:
        raise ContestError("За свою заявку голосовать нельзя")
    params = {"u": user_id, "n": entry.nomination, "e": entry_id, "d": today(), "t": now_iso()}
    given = (await db.execute(text("SELECT entry_id FROM contest_votes WHERE user_id = :u AND nomination = :n AND day = :d"), params)).first()
    if given and given.entry_id == entry_id:
        raise ContestError("Сегодня вы уже голосовали за этого участника — приходите завтра")
    await db.execute(text("UPDATE contest_votes SET entry_id = :e, created_at = :t WHERE user_id = :u AND nomination = :n AND day = :d") if given
                     else text("INSERT INTO contest_votes (user_id, nomination, entry_id, day, created_at) VALUES (:u, :n, :e, :d, :t)"),
                     params)
    await db.commit()


async def _tickets(db, user_id: Optional[str] = None) -> dict[str, int]:
    """Draw tickets: the number of different days each resident voted on."""
    where, params = ("WHERE user_id = :u ", {"u": user_id}) if user_id else ("", {})
    rows = (await db.execute(text(f"SELECT user_id, COUNT(DISTINCT day) FROM contest_votes {where}GROUP BY user_id"), params)).all()
    return {r[0]: int(r[1]) for r in rows}


def _mask(name: str, phone: str) -> str:
    first = (name or "").strip().split(" ")[0][:20] or "Житель"
    digits = re.sub(r"\D", "", phone or "")
    return f"{first}, …{digits[-2:]}" if len(digits) >= 2 else first


async def _draw_rows(db) -> list:
    return (await db.execute(text(
        "SELECT d.user_id, d.tickets, u.name AS user_name, u.phone AS user_phone FROM contest_draw d "
        "LEFT JOIN users u ON u.id = d.user_id ORDER BY d.id"))).all()


async def hold_draw(db) -> list[dict]:
    """Pick the voters' prize winners once voting is over: more voting days, more chances; nobody wins twice."""
    settings = await get_settings(db)
    if phase(settings) != "results":
        raise ContestError("Розыгрыш — после окончания голосования")
    if await _draw_rows(db):
        raise ContestError("Розыгрыш уже проведён")
    pool = await _tickets(db)
    if not pool:
        raise ContestError("Пока никто не голосовал")
    rng = secrets.SystemRandom()
    stamp = now_iso()
    for _ in range(min(settings["draw_count"], len(pool))):
        user_id = rng.choices(list(pool), weights=list(pool.values()))[0]
        await db.execute(text("INSERT INTO contest_draw (user_id, tickets, created_at) VALUES (:u, :n, :t)"),
                         {"u": user_id, "n": pool.pop(user_id), "t": stamp})
    await db.commit()
    return (await admin_view(db))["draw"]


def set_places(entries: list[dict]) -> None:
    """Places by votes across all nominations, as the prizes are given: equal votes share a place, no votes — no place.

    Places marked by the owner are final and replace the count.
    """
    if any(e["place"] for e in entries):
        return
    for e in entries:
        if e["votes"]:
            e["place"] = 1 + sum(1 for other in entries if other["votes"] > e["votes"])


async def public_view(db, user_id: Optional[str]) -> dict:
    """Everything the contest page shows. Vote counts and places appear only once voting has started."""
    settings = await get_settings(db)
    current = phase(settings)
    counts = await _votes(db) if current in ("vote", "results") else {}
    rows = (await db.execute(text("SELECT * FROM contest_entries WHERE status = 'published' ORDER BY id"))).all()
    entries = []
    for r in rows:
        e = _row(r)
        entries.append({k: e[k] for k in ("id", "nomination", "title", "street", "about", "photos", "place")}
                       | {"votes": counts.get(e["id"], 0) if counts else None, "mine": e["user_id"] == user_id})
    if counts:
        set_places(entries)
    if current in ("vote", "results"):
        entries.sort(key=lambda e: (e["place"] or 99, -(e["votes"] or 0), e["id"]))
    mine: dict = {"entries": [], "votes": {}, "tickets": 0}
    if user_id:
        own = (await db.execute(text("SELECT * FROM contest_entries WHERE user_id = :u ORDER BY id"), {"u": user_id})).all()
        mine["entries"] = [{k: v for k, v in _row(r).items() if k != "user_id"} for r in own]
        letters = {r.entry_id: r.key for r in (await db.execute(text(
            "SELECT l.entry_id, l.key FROM contest_letters l JOIN contest_entries e ON e.id = l.entry_id "
            "WHERE e.user_id = :u AND l.released_at IS NOT NULL"), {"u": user_id})).all()}
        for entry in mine["entries"]:
            entry["letter"] = letters.get(entry["id"])
        voted = (await db.execute(text("SELECT nomination, entry_id FROM contest_votes WHERE user_id = :u AND day = :d"),
                                  {"u": user_id, "d": today()})).all()
        mine["votes"] = {r[0]: int(r[1]) for r in voted}
        mine["tickets"] = (await _tickets(db, user_id)).get(user_id, 0)
    draw = [_mask(r.user_name, r.user_phone) for r in await _draw_rows(db)]
    public_settings = {k: settings[k] for k in PUBLIC_SETTINGS}
    return {"phase": current, "settings": public_settings, "entries": entries, "mine": mine, "draw": draw,
            "signed_in": bool(user_id)}


# ---------------- admin ----------------
async def admin_view(db) -> dict:
    settings = await get_settings(db)
    counts = await _votes(db)
    rows = (await db.execute(text(
        "SELECT e.*, u.name AS user_name, u.phone AS user_phone FROM contest_entries e "
        "LEFT JOIN users u ON u.id = e.user_id ORDER BY e.id DESC"))).all()
    entries = [_row(r) | {"votes": counts.get(r.id, 0), "user_name": r.user_name or "", "user_phone": r.user_phone or ""} for r in rows]
    tickets = await _tickets(db)
    draw = [{"name": r.user_name or "", "phone": r.user_phone or "", "tickets": r.tickets} for r in await _draw_rows(db)]
    return {"settings": settings, "phase": phase(settings), "entries": entries, "draw": draw,
            "voters": len(tickets), "tickets": sum(tickets.values())}


async def admin_update(db, entry_id: int, body: dict) -> None:
    row = (await db.execute(text("SELECT id FROM contest_entries WHERE id = :id"), {"id": entry_id})).first()
    if not row:
        raise ContestError("Заявка не найдена")
    sets, params = [], {"id": entry_id, "t": now_iso()}
    if "status" in body:
        if body["status"] not in STATUSES:
            raise ContestError("Неизвестный статус")
        sets.append("status = :st")
        params["st"] = body["status"]
        sets.append("reason = :r")
        params["r"] = str(body.get("reason") or "").strip()[:200] or None
    if "place" in body:
        place = body["place"]
        if place not in (None, 1, 2, 3):
            raise ContestError("Место — 1, 2 или 3")
        sets.append("place = :pl")
        params["pl"] = place
    if sets:
        await db.execute(text(f"UPDATE contest_entries SET {', '.join(sets)}, updated_at = :t WHERE id = :id"), params)
        await db.commit()
