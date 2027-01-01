"""«Новости Сортировки»: everything the editors publish for residents — news, events, memos and polls.

A card lives as one JSON document (like partner pages) so the editorial format can grow without schema changes.
Residents vote in the card's poll once (a later vote replaces the earlier one); the discussion is an ordinary
«Вся Сортировка» post written by the editorial account.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import text

from services import indexnow, neighbors

_ready: set[int] = set()

TOPICS = ("transport", "events", "utilities", "weather", "useful", "sport", "polls")
"""Older cards have no topic: they stay in the common feed until an editor gives them one."""

MARKS = ("topic", "pin_until", "urgent_until", "cancelled_note", "update_slug")
"""Set by editors apart from the text, so saving the text again does not lose them."""

KEPT = (*MARKS, "published_at", "edited_at", "video_url")
LISTED = ("slug", "title", "summary", "badge", "category", "image_url", "created_at")
FEED_MAX = 500


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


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
    for stmt in (
        "CREATE TABLE IF NOT EXISTS useful_cards (slug VARCHAR(80) PRIMARY KEY, content TEXT NOT NULL, "
        "published INTEGER DEFAULT 0, discussion_post_id INTEGER, created_at VARCHAR(32), updated_at VARCHAR(32))",
        "CREATE TABLE IF NOT EXISTS useful_votes (slug VARCHAR(80) NOT NULL, user_id VARCHAR(64) NOT NULL, "
        "choice INTEGER NOT NULL, created_at VARCHAR(32))",
        "CREATE UNIQUE INDEX IF NOT EXISTS useful_votes_once ON useful_votes (slug, user_id)",
    ):
        await db.execute(text(stmt))
    await db.commit()


def _card(row) -> dict:
    content = json.loads(row.content or "{}")
    return {**content, "slug": row.slug, "published": bool(row.published), "discussion_post_id": row.discussion_post_id,
            "created_at": row.created_at, "updated_at": row.updated_at}


def _published_at(card: dict) -> str:
    return card.get("published_at") or card.get("created_at") or ""


def _open_until(card: dict, key: str, now: datetime) -> bool:
    try:
        return datetime.fromisoformat(card.get(key) or "") > now
    except (TypeError, ValueError):
        return False


def poll_open(card: dict, now: Optional[datetime] = None) -> bool:
    poll = card.get("poll")
    if not poll:
        return False
    return not poll.get("closes_at") or _open_until(poll, "closes_at", now or datetime.now(timezone.utc))


def teaser(card: dict) -> dict:
    out = {k: card.get(k) for k in LISTED}
    for key in ("topic", "event_at", "valid_from", "valid_until", "addresses", "pin_until", "urgent_until", "edited_at", "cancelled_note", "update_slug"):
        if card.get(key):
            out[key] = card[key]
    return {**out, "published_at": _published_at(card), "poll_open": poll_open(card)}


async def listing(db, *, include_drafts: bool = False, limit: int = 50) -> list[dict]:
    await ensure_tables(db)
    where = "" if include_drafts else "WHERE published = 1"
    rows = (await db.execute(text(f"SELECT * FROM useful_cards {where} ORDER BY created_at DESC LIMIT :n"), {"n": limit})).all()
    return [_card(r) for r in rows]


def _words(value: str) -> list[str]:
    return value.casefold().replace("ё", "е").split()


def _searchable(card: dict) -> str:
    program = [f"{p.get('time', '')} {p.get('title', '')}" for p in card.get("program") or []]
    parts = [card.get(k) or "" for k in ("title", "summary", "badge", "category", "body", "place", "route", "addresses")]
    return " ".join(_words(" ".join([*parts, *(card.get("changes") or []), *(card.get("actions") or []), *program])))


def _position(card: dict) -> str:
    return f"{_published_at(card)}|{card['slug']}"


async def feed(db, *, topics: tuple[str, ...] = (), query: str = "", before: str = "", limit: int = 12) -> dict:
    """A page of the feed, newest first. Without filters the urgent and the pinned cards stand apart and are not repeated below."""
    now = datetime.now(timezone.utc)
    cards = sorted(await listing(db, limit=FEED_MAX), key=_position, reverse=True)
    urgent = [c for c in cards if _open_until(c, "urgent_until", now) and (not topics or c.get("topic") in topics)]
    words = _words(query)
    if words:
        urgent = []
    urgent_slugs = {c["slug"] for c in urgent}
    pinned = None
    if not topics and not words:
        pinned = next((c for c in cards if _open_until(c, "pin_until", now) and c["slug"] not in urgent_slugs), None)
    apart = urgent_slugs | ({pinned["slug"]} if pinned else set())
    # Hundreds of short cards at most, so the search reads them all here: SQL lower() does not know Cyrillic everywhere.
    rows = [c for c in cards if c["slug"] not in apart and (not topics or c.get("topic") in topics)
            and all(w in _searchable(c) for w in words)]
    page = [c for c in rows if not before or _position(c) < before]
    shown = page[:limit]
    return {
        "urgent": [teaser(c) for c in urgent], "pinned": teaser(pinned) if pinned else None,
        "items": [teaser(c) for c in shown], "total": len(rows),
        "next": _position(shown[-1]) if len(page) > limit else None,
        # Changes when something new, urgent or pinned appears: the open page then offers to refresh.
        "stamp": "|".join([_published_at(cards[0]) if cards else "", *sorted(urgent_slugs), pinned["slug"] if pinned else ""]),
    }


async def by_slugs(db, slugs: list[str]) -> list[dict]:
    """Saved cards in the order they were saved; the ones taken off are left out."""
    found = {c["slug"]: c for c in await listing(db, limit=FEED_MAX)}
    return [teaser(found[s]) for s in slugs if s in found]


async def get(db, slug: str, *, include_drafts: bool = False) -> Optional[dict]:
    await ensure_tables(db)
    row = (await db.execute(text("SELECT * FROM useful_cards WHERE slug = :s"), {"s": slug})).first()
    if not row or (not row.published and not include_drafts):
        return None
    return _card(row)


async def poll_results(db, card: dict, user_id: Optional[str]) -> dict:
    options = (card.get("poll") or {}).get("options") or []
    rows = (await db.execute(text("SELECT choice, COUNT(*) AS n FROM useful_votes WHERE slug = :s GROUP BY choice"),
                             {"s": card["slug"]})).all()
    counts = [0] * len(options)
    for r in rows:
        if 0 <= r.choice < len(counts):
            counts[r.choice] = int(r.n)
    mine = None
    if user_id:
        mine = (await db.execute(text("SELECT choice FROM useful_votes WHERE slug = :s AND user_id = :u"),
                                 {"s": card["slug"], "u": user_id})).scalar()
    return {"counts": counts, "total": sum(counts), "mine": mine}


async def vote(db, card: dict, user_id: str, choice: int) -> dict:
    options = (card.get("poll") or {}).get("options") or []
    if not 0 <= choice < len(options):
        raise ValueError("Выберите вариант ответа")
    if not poll_open(card):
        raise ValueError("Опрос закрыт")
    params = {"s": card["slug"], "u": user_id, "c": choice, "t": now_iso()}
    updated = await db.execute(text("UPDATE useful_votes SET choice = :c, created_at = :t WHERE slug = :s AND user_id = :u"), params)
    if not updated.rowcount:
        await db.execute(text("INSERT INTO useful_votes (slug, user_id, choice, created_at) VALUES (:s, :u, :c, :t)"), params)
    await db.commit()
    return await poll_results(db, card, user_id)


async def save(db, slug: str, content: dict, published: bool) -> dict:
    """Create or update a card; the first publication opens its discussion in «Вся Сортировка»."""
    await ensure_tables(db)
    stamp = now_iso()
    existing = (await db.execute(text("SELECT * FROM useful_cards WHERE slug = :s"), {"s": slug})).first()
    old = json.loads(existing.content or "{}") if existing else {}
    content = {**{k: old[k] for k in KEPT if k in old}, **content}
    was_public = bool(existing and existing.published)
    if published and not content.get("published_at"):
        content["published_at"] = existing.created_at if was_public else stamp
    if was_public and _text_of(old) != _text_of(content):
        content["edited_at"] = stamp
    body = json.dumps(content, ensure_ascii=False)
    if existing:
        await db.execute(text("UPDATE useful_cards SET content = :c, published = :p, updated_at = :t WHERE slug = :s"),
                         {"c": body, "p": int(published), "t": stamp, "s": slug})
    else:
        await db.execute(text("INSERT INTO useful_cards (slug, content, published, created_at, updated_at) VALUES (:s, :c, :p, :t, :t)"),
                         {"s": slug, "c": body, "p": int(published), "t": stamp})
    await db.commit()
    card = await get(db, slug, include_drafts=True)
    if published and not card["discussion_post_id"]:
        post_id = await neighbors.editorial_post(db, discussion_text(card))
        await db.execute(text("UPDATE useful_cards SET discussion_post_id = :p WHERE slug = :s"), {"p": post_id, "s": slug})
        await db.commit()
        card["discussion_post_id"] = post_id
    if published or was_public:
        await indexnow.submit([f"/useful/{slug}", "/useful"])
    return card


def _text_of(content: dict) -> dict:
    """What a reader sees, without marks and empty fields: only its change makes a card «обновлено»."""
    return {k: v for k, v in content.items() if v and k not in KEPT}


async def set_marks(db, slug: str, marks: dict) -> Optional[dict]:
    card = await get(db, slug, include_drafts=True)
    if not card:
        return None
    row = (await db.execute(text("SELECT content FROM useful_cards WHERE slug = :s"), {"s": slug})).scalar()
    content = json.loads(row or "{}")
    for key in MARKS:
        if key in marks:
            if marks[key]:
                content[key] = marks[key]
            else:
                content.pop(key, None)
    await db.execute(text("UPDATE useful_cards SET content = :c, updated_at = :t WHERE slug = :s"),
                     {"c": json.dumps(content, ensure_ascii=False), "t": now_iso(), "s": slug})
    await db.commit()
    return await get(db, slug, include_drafts=True)


def discussion_text(card: dict) -> str:
    question = (card.get("poll") or {}).get("question") or "Что думаете?"
    return f"💡 Полезно знать: {card['title']}\n\n{card.get('summary') or ''}\n\n{question} Подробности: sortirovka24.kz/useful/{card['slug']}".strip()


def public(card: dict, poll: dict) -> dict[str, Any]:
    out = {k: v for k, v in card.items() if k != "published"}
    return {**out, "published_at": _published_at(card), "poll_open": poll_open(card), "poll_results": poll}
