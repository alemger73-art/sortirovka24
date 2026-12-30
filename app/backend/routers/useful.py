"""«Новости Сортировки»: the feed, cards with a poll and saved cards; editors save and mark them from the admin panel."""
from __future__ import annotations

import re
from datetime import date, datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from core.admin_guard import require_panel_admin
from core.database import get_db
from services import street_alerts, useful as svc
from services.account_session import resolve_account_user

router = APIRouter(prefix="/api/v1/useful", tags=["useful"])
Auth = Header(default=None, alias="Authorization")
Topic = Literal["transport", "events", "utilities", "weather", "useful", "sport", "polls"]
RESERVED = {"feed", "saved", "admin"}
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{1,78}$")


def _utc(value: Optional[datetime]) -> Optional[datetime]:
    if value and value.tzinfo is None:
        raise ValueError("Укажите время с часовым поясом")
    return value.astimezone(timezone.utc) if value else None


class Phone(BaseModel):
    number: str = Field(min_length=2, max_length=20)
    label: str = Field(min_length=2, max_length=40)


class Source(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    url: str = Field(default="", max_length=400)


class Poll(BaseModel):
    question: str = Field(min_length=3, max_length=160)
    options: list[str] = Field(min_length=2, max_length=5)
    closes_at: Optional[datetime] = None

    @field_validator("closes_at")
    @classmethod
    def zoned(cls, value: Optional[datetime]) -> Optional[datetime]:
        return _utc(value)


class ProgramRow(BaseModel):
    time: str = Field(min_length=1, max_length=20)         # «00:30–03:00»
    title: str = Field(min_length=2, max_length=160)


class Card(BaseModel):
    title: str = Field(min_length=5, max_length=160)
    summary: str = Field(default="", max_length=300)
    badge: str = Field(default="", max_length=40)          # «с 21 ноября»
    category: str = Field(default="", max_length=40)       # «Дети и школа», «Выплаты»…
    image_url: str = Field(default="", max_length=400)
    image_caption: str = Field(default="", max_length=200)
    image_author: str = Field(default="", max_length=100)
    topic: Optional[Topic] = None
    body: str = Field(default="", max_length=12000)        # paragraphs are divided by an empty line
    place: str = Field(default="", max_length=200)
    route: str = Field(default="", max_length=200)
    addresses: str = Field(default="", max_length=600)
    event_at: Optional[datetime] = None
    valid_from: Optional[date] = None
    valid_until: Optional[date] = None
    program: list[ProgramRow] = Field(default_factory=list, max_length=20)
    changes: list[str] = Field(default_factory=list, max_length=8)
    actions: list[str] = Field(default_factory=list, max_length=8)
    phones: list[Phone] = Field(default_factory=list, max_length=4)
    source: Optional[Source] = None
    poll: Optional[Poll] = None

    @field_validator("event_at")
    @classmethod
    def zoned(cls, value: Optional[datetime]) -> Optional[datetime]:
        return _utc(value)

    @model_validator(mode="after")
    def says_something(self):
        if not (self.changes or self.body.strip() or self.program):
            raise ValueError("Нужен текст, пункты или программа")
        if self.valid_from and self.valid_until and self.valid_from > self.valid_until:
            raise ValueError("Срок заканчивается раньше, чем начинается")
        return self

    @field_validator("changes", "actions")
    @classmethod
    def lines(cls, value: list[str]) -> list[str]:
        cleaned = [v.strip() for v in value if v and v.strip()]
        if any(len(v) > 400 for v in cleaned):
            raise ValueError("Пункт длиннее 400 символов")
        return cleaned


class SaveBody(BaseModel):
    card: Card
    published: bool = False


class Marks(BaseModel):
    """Only the sent fields change; an empty one takes the mark off."""
    topic: Optional[Topic] = None
    pin_until: Optional[datetime] = None
    urgent_until: Optional[datetime] = None
    cancelled_note: Optional[str] = Field(default=None, max_length=300)
    update_slug: Optional[str] = Field(default=None, max_length=80)

    @field_validator("pin_until", "urgent_until")
    @classmethod
    def zoned(cls, value: Optional[datetime]) -> Optional[datetime]:
        return _utc(value)


class VoteBody(BaseModel):
    choice: int


async def _user_id(db, authorization) -> Optional[str]:
    user = await resolve_account_user(db, authorization)
    return str(user.id) if user else None


@router.get("")
async def cards(db: AsyncSession = Depends(get_db)):
    return {"items": [svc.teaser(c) for c in await svc.listing(db)]}


@router.get("/feed")
async def feed(
    topics: str = Query(default="", max_length=120), q: str = Query(default="", max_length=100),
    before: str = Query(default="", max_length=130), limit: int = Query(default=12, ge=1, le=50),
    db: AsyncSession = Depends(get_db),
):
    chosen = tuple(t for t in topics.split(",") if t in svc.TOPICS)
    return await svc.feed(db, topics=chosen, query=q, before=before, limit=limit)


@router.get("/saved")
async def saved(slugs: str = Query(default="", max_length=8000), db: AsyncSession = Depends(get_db)):
    """Bookmarks live on the phone; here they turn into cards."""
    return {"items": await svc.by_slugs(db, [s for s in slugs.split(",") if SLUG.match(s)][:100])}


@router.get("/admin", dependencies=[Depends(require_panel_admin)])
async def admin_cards(db: AsyncSession = Depends(get_db)):
    return {"items": await svc.listing(db, include_drafts=True, limit=svc.FEED_MAX)}


@router.put("/admin/{slug}", dependencies=[Depends(require_panel_admin)])
async def save_card(slug: str, body: SaveBody, db: AsyncSession = Depends(get_db)):
    if not SLUG.match(slug) or slug in RESERVED:
        raise HTTPException(422, "Адрес карточки: латиница, цифры и дефис")
    content = body.card.model_dump(mode="json")
    if "topic" not in body.card.model_fields_set:
        content.pop("topic")  # a text saved without a topic keeps the one the card already has
    saved = await svc.save(db, slug, content, body.published)
    await street_alerts.propose(db, saved)
    return saved


@router.patch("/admin/{slug}/marks", dependencies=[Depends(require_panel_admin)])
async def mark_card(slug: str, body: Marks, db: AsyncSession = Depends(get_db)):
    if body.update_slug and (body.update_slug == slug or not await svc.get(db, body.update_slug)):
        raise HTTPException(422, "Новость с обновлением не найдена")
    card = await svc.set_marks(db, slug, body.model_dump(mode="json", exclude_unset=True))
    if not card:
        raise HTTPException(404, "Карточка не найдена")
    await street_alerts.propose(db, card)
    return card


@router.get("/{slug}")
async def card(slug: str, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    found = await svc.get(db, slug)
    if not found:
        raise HTTPException(404, "Карточка не найдена")
    return svc.public(found, await svc.poll_results(db, found, await _user_id(db, authorization)))


@router.post("/{slug}/vote")
async def vote(slug: str, body: VoteBody, authorization: str | None = Auth, db: AsyncSession = Depends(get_db)):
    found = await svc.get(db, slug)
    if not found:
        raise HTTPException(404, "Карточка не найдена")
    user_id = await _user_id(db, authorization)
    if not user_id:
        raise HTTPException(401, "Войдите, чтобы проголосовать")
    try:
        return await svc.vote(db, found, user_id, body.choice)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None
