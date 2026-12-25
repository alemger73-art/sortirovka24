"""ИИ-студия Сортировки 24: residents order AI greetings, cards and living photos for credits.

Credits live in their own wallet (1 credit = 1 ₸), separate from DAM ALEM bonuses. A resident tops up by a Kaspi
transfer, the owner confirms it in Telegram, credits arrive. An order is paid up front; if the generation fails
the credits come back by themselves. Generations run at fal.ai (services/fal_client.py) in the background loop
`run_forever`. While the studio is switched off only the owner can use it — that is the test mode.
"""
from __future__ import annotations

import asyncio
import base64
import html
import io
import json
import logging
import re
import secrets
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Optional
from zoneinfo import ZoneInfo

import httpx
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps
from sqlalchemy import text

from services import ai_models, ai_presets, ai_prompt, fal_client

logger = logging.getLogger(__name__)
KZ = ZoneInfo("Asia/Almaty")
ASSETS = Path(__file__).resolve().parent.parent / "assets"
FONT = ASSETS / "fonts" / "InterDisplay-ExtraBold.otf"
DED_MOROZ_IMAGE = ASSETS / "ai" / "ded-moroz.jpg"
TOPIC_TOPUP = "paid"
TOPIC_REPORT = "reports"
TOPIC_ALERT = "alerts"

MAX_UPLOAD_BYTES = 8 * 1024 * 1024
UPLOADS_PER_DAY = 20
ACTIVE_JOBS = 3
STAGE_TIMEOUT = timedelta(minutes=25)
MAX_POLL_ERRORS = 6
KEEP_INPUTS = timedelta(days=7)
KEEP_RESULTS = timedelta(days=30)
FILE_KEY_RE = re.compile(r"^[0-9a-f]{16}$")

DEFAULTS: dict[str, Any] = {
    "enabled": False,
    "kaspi_phone": "8 700 345 28 54",
    "kaspi_name": "Асия К.",
    "packs": [[1000, 1000], [3000, 3300], [5000, 6000]],   # [₸ to pay, credits]
    "prices": {"card": 190, "animate": 990, "ded_moroz": 1990},
    "dm_voice": "r4256qLvKeOxOXgXDwuR",
    "usd_rate": 520,      # ₸ for one US dollar
    "markup": 2.5,        # resident's price = our fal cost × rate × markup
    "covers": {},         # template id → example result shown on its card
    "welcome_credits": 60,  # a present on the first visit: one photo template free
    "last_report": "",    # the day of the last evening report to the owner
    "testers": ["7002955045"],  # phones (last 10 digits) that see the closed studio and test it for free
}

# ---------------- templates ----------------
CARD_STYLES = {
    "snow": "Turn this photo into a festive New Year greeting card: keep every person and face exactly as they are, "
            "add gentle falling snow, a snowy winter background with a decorated fir tree and warm golden garland lights, "
            "cozy magical evening atmosphere. Leave the lower fifth of the picture calm and uncluttered for a caption. No text, no letters.",
    "fairy": "Turn this photo into a fairy-tale New Year illustration in the style of a classic Soviet New Year postcard: keep the "
             "people and faces recognisable, soft painted look, snowflakes, stars, a fir tree with toys. "
             "Leave the lower fifth calm for a caption. No text, no letters.",
    "fireworks": "Turn this photo into a festive New Year night card: keep every person and face exactly as they are, add colourful "
                 "fireworks in a dark blue sky, sparkles and snow. Leave the lower fifth calm for a caption. No text, no letters.",
}
ANIMATE_MOTIONS = {
    "smile": "The people in the photo come to life: they smile warmly, blink and slightly move their heads, natural gentle motion, "
             "the camera stays still.",
    "snow": "Soft snow starts falling over the scene, the people breathe and smile slightly, lights twinkle, calm camera.",
    "wave": "The people in the photo smile and wave hello to the camera in a friendly way, natural motion, the camera stays still.",
}
DM_DEEDS = {
    "study": ("хорошо учился", "хорошо училась"),
    "help": ("помогал маме и папе", "помогала маме и папе"),
    "kind": ("был добрым и смелым", "была доброй и смелой"),
    "sport": ("занимался спортом и не сдавался", "занималась спортом и не сдавалась"),
}
TEMPLATES = {
    "card": {"title": "Новогодняя открытка", "kind": "image", "photo": True,
             "steps": [("edit", "fal-ai/nano-banana/edit")]},
    "animate": {"title": "Оживить фото", "kind": "video", "photo": True,
                "steps": [("video", "fal-ai/kling-video/v2.5-turbo/pro/image-to-video")]},
    "ded_moroz": {"title": "Видео от Деда Мороза", "kind": "video", "photo": False,
                  "steps": [("voice", "elevenlabs/tts/eleven-v4"), ("video", "fal-ai/kling-video/ai-avatar/v2/standard")]},
}
STATUS_RU = {"queued": "в очереди", "running": "создаётся", "done": "готово", "failed": "не получилось"}
STAGE_RU = {"edit": "Рисуем образ", "images": "Рисуем", "image": "Улучшаем качество", "video": "Оживляем", "voice": "Записываем голос"}
STAGE_SECONDS = {"edit": 25, "images": 25, "image": 30, "video": 120, "voice": 15}
_BANNED = re.compile(r"(ху[йияеё]|пизд|еба[лнт]|ёба|бля[дт]|сук[аи]|муда|пидор|залуп|гандон|шлюх|наркот|убей|убить)", re.I)
_ready: set[int] = set()
_last_alert: dict[str, datetime] = {}


class StudioError(ValueError):
    """A resident's request that cannot be done; the message is shown to them as is."""


def now() -> datetime:
    return datetime.now(KZ)


def now_iso() -> str:
    return now().isoformat(timespec="seconds")


# ---------------- tables ----------------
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
    for ddl in (
        "CREATE TABLE IF NOT EXISTS ai_settings (id INTEGER PRIMARY KEY, data TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS ai_wallets (user_id VARCHAR(64) PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0, updated_at VARCHAR(32))",
        f"CREATE TABLE IF NOT EXISTS ai_ledger (id {pk}, user_id VARCHAR(64) NOT NULL, delta INTEGER NOT NULL, "
        "reason VARCHAR(16) NOT NULL, ref VARCHAR(64), created_at VARCHAR(32))",
        f"CREATE TABLE IF NOT EXISTS ai_topups (id {pk}, user_id VARCHAR(64) NOT NULL, amount INTEGER NOT NULL, credits INTEGER NOT NULL, "
        "status VARCHAR(16) NOT NULL, created_at VARCHAR(32), decided_at VARCHAR(32))",
        "CREATE TABLE IF NOT EXISTS ai_files (key VARCHAR(16) PRIMARY KEY, user_id VARCHAR(64) NOT NULL, kind VARCHAR(8) NOT NULL, "
        "mime VARCHAR(32) NOT NULL, data TEXT NOT NULL, created_at VARCHAR(32))",
        f"CREATE TABLE IF NOT EXISTS ai_jobs (id {pk}, user_id VARCHAR(64) NOT NULL, template VARCHAR(16) NOT NULL, params TEXT NOT NULL, "
        "status VARCHAR(16) NOT NULL, stage INTEGER NOT NULL DEFAULT 0, provider TEXT, cost INTEGER NOT NULL DEFAULT 0, "
        "result_url TEXT, error TEXT, created_at VARCHAR(32), updated_at VARCHAR(32))",
        "CREATE INDEX IF NOT EXISTS ix_ai_jobs_status ON ai_jobs (status)",
        "CREATE INDEX IF NOT EXISTS ix_ai_jobs_user ON ai_jobs (user_id)",
        "CREATE INDEX IF NOT EXISTS ix_ai_ledger_user ON ai_ledger (user_id)",
    ):
        await db.execute(text(ddl))
    await db.commit()


# ---------------- settings ----------------
def clean_settings(raw: dict) -> dict:
    out = json.loads(json.dumps(DEFAULTS))
    if "enabled" in raw:
        out["enabled"] = bool(raw["enabled"])
    for key in ("kaspi_phone", "kaspi_name", "dm_voice"):
        if isinstance(raw.get(key), str) and raw[key].strip():
            out[key] = raw[key].strip()[:60]
    packs = raw.get("packs")
    if isinstance(packs, list):
        good = [[int(p[0]), int(p[1])] for p in packs if isinstance(p, (list, tuple)) and len(p) == 2
                and str(p[0]).isdigit() and str(p[1]).isdigit() and 100 <= int(p[0]) <= 100000 and int(p[0]) <= int(p[1]) <= 200000]
        out["packs"] = good[:5] or out["packs"]
    for key, low, high in (("usd_rate", 300, 1000), ("markup", 1.0, 10.0)):
        try:
            value = float(raw.get(key, out[key]))
            out[key] = value if low <= value <= high else out[key]
        except (TypeError, ValueError):
            pass
    welcome = raw.get("welcome_credits")
    if isinstance(welcome, int) and 0 <= welcome <= 1000:
        out["welcome_credits"] = welcome
    if isinstance(raw.get("last_report"), str):
        out["last_report"] = raw["last_report"][:10]
    testers = raw.get("testers")
    if isinstance(testers, list):
        out["testers"] = [d for d in (re.sub(r"\D", "", str(t))[-10:] for t in testers[:20]) if len(d) == 10]
    covers = raw.get("covers")
    if isinstance(covers, dict):
        out["covers"] = {k: v for k, v in covers.items() if k in ai_presets.PRESETS and isinstance(v, str)
                         and (v.startswith("/api/v1/ai-studio/files/") or v.startswith("https://"))}
    prices = raw.get("prices")
    if isinstance(prices, dict):
        for name in TEMPLATES:
            value = prices.get(name)
            if isinstance(value, int) and 0 < value <= 50000:
                out["prices"][name] = value
    return out


async def get_settings(db) -> dict:
    await ensure_tables(db)
    row = (await db.execute(text("SELECT data FROM ai_settings WHERE id = 1"))).first()
    return clean_settings(json.loads(row[0]) if row else {})


async def save_settings(db, updates: dict) -> dict:
    merged = clean_settings({**(await get_settings(db)), **(updates or {})})
    data = json.dumps(merged, ensure_ascii=False)
    if not (await db.execute(text("UPDATE ai_settings SET data = :d WHERE id = 1"), {"d": data})).rowcount:
        await db.execute(text("INSERT INTO ai_settings (id, data) VALUES (1, :d)"), {"d": data})
    await db.commit()
    return merged


# ---------------- wallet ----------------
async def balance(db, user_id: str) -> int:
    await ensure_tables(db)
    return int((await db.execute(text("SELECT balance FROM ai_wallets WHERE user_id = :u"), {"u": user_id})).scalar() or 0)


async def _move(db, user_id: str, delta: int, reason: str, ref: str) -> bool:
    """Change the balance atomically; never below zero. The caller commits."""
    stamp = now_iso()
    changed = (await db.execute(text(
        "UPDATE ai_wallets SET balance = balance + :d, updated_at = :t WHERE user_id = :u AND balance + :d >= 0"),
        {"d": delta, "t": stamp, "u": user_id})).rowcount
    if not changed:
        if delta < 0 or await db.scalar(text("SELECT 1 FROM ai_wallets WHERE user_id = :u"), {"u": user_id}):
            return False
        await db.execute(text("INSERT INTO ai_wallets (user_id, balance, updated_at) VALUES (:u, :d, :t)"),
                         {"u": user_id, "d": delta, "t": stamp})
    await db.execute(text("INSERT INTO ai_ledger (user_id, delta, reason, ref, created_at) VALUES (:u, :d, :r, :f, :t)"),
                     {"u": user_id, "d": delta, "r": reason, "f": ref, "t": stamp})
    return True


def is_tester(user, settings: dict) -> bool:
    """The owner's own phone account and helpers he named: they see the studio while it is closed."""
    phone = re.sub(r"\D", "", str(getattr(user, "phone", "") or ""))[-10:]
    return bool(user) and len(phone) == 10 and phone in settings["testers"]


async def give_welcome(db, user_id: str) -> int:
    """The first visit of a signed-in resident: credits for one free try, once per account. Returns what was given."""
    amount = (await get_settings(db))["welcome_credits"]
    if not amount or await db.scalar(text("SELECT 1 FROM ai_ledger WHERE user_id = :u AND reason = 'welcome'"), {"u": user_id}):
        return 0
    await _move(db, user_id, amount, "welcome", "first-visit")
    await db.commit()
    return amount


async def gift(db, user_id: str, amount: int, note: str) -> None:
    """Credits from the owner (a contest prize, a partner)."""
    await _move(db, user_id, amount, "gift", note[:60])
    await db.commit()


async def history(db, user_id: str, limit: int = 30) -> list[dict]:
    rows = (await db.execute(text("SELECT delta, reason, ref, created_at FROM ai_ledger WHERE user_id = :u ORDER BY id DESC LIMIT :n"),
                             {"u": user_id, "n": limit})).all()
    return [{"delta": r.delta, "reason": r.reason, "ref": r.ref, "at": r.created_at} for r in rows]


# ---------------- top-ups ----------------
async def create_topup(db, user_id: str, amount: int) -> dict:
    settings = await get_settings(db)
    pack = next((p for p in settings["packs"] if p[0] == amount), None)
    if not pack:
        raise StudioError("Выберите сумму пополнения из списка")
    waiting = await db.scalar(text("SELECT COUNT(*) FROM ai_topups WHERE user_id = :u AND status = 'pending'"), {"u": user_id})
    if (waiting or 0) >= 2:
        raise StudioError("У вас уже есть пополнение на проверке — дождитесь подтверждения")
    stamp = now_iso()
    await db.execute(text("INSERT INTO ai_topups (user_id, amount, credits, status, created_at) VALUES (:u, :a, :c, 'pending', :t)"),
                     {"u": user_id, "a": pack[0], "c": pack[1], "t": stamp})
    topup_id = await db.scalar(text("SELECT MAX(id) FROM ai_topups WHERE user_id = :u AND created_at = :t"), {"u": user_id, "t": stamp})
    await db.commit()
    return {"id": topup_id, "amount": pack[0], "credits": pack[1], "status": "pending", "code": f"AI-{topup_id}",
            "kaspi_phone": settings["kaspi_phone"], "kaspi_name": settings["kaspi_name"]}


async def own_topups(db, user_id: str) -> list[dict]:
    rows = (await db.execute(text("SELECT id, amount, credits, status, created_at FROM ai_topups WHERE user_id = :u ORDER BY id DESC LIMIT 10"),
                             {"u": user_id})).all()
    return [{"id": r.id, "amount": r.amount, "credits": r.credits, "status": r.status, "code": f"AI-{r.id}", "at": r.created_at} for r in rows]


async def decide_topup(db, topup_id: int, paid: bool) -> str:
    """The owner's ✅/❌ in Telegram. Only a pending top-up changes, so a second tap does nothing."""
    from services.user_notifications import enqueue_notification
    await ensure_tables(db)
    row = (await db.execute(text("SELECT * FROM ai_topups WHERE id = :i"), {"i": topup_id})).first()
    if not row:
        return "Пополнение не найдено"
    if row.status != "pending":
        return "Уже отмечено: " + ("оплачено" if row.status == "paid" else "отклонено")
    status = "paid" if paid else "rejected"
    claimed = (await db.execute(text("UPDATE ai_topups SET status = :s, decided_at = :t WHERE id = :i AND status = 'pending'"),
                                {"s": status, "t": now_iso(), "i": topup_id})).rowcount
    if not claimed:
        return "Уже отмечено"
    if paid:
        await _move(db, row.user_id, row.credits, "topup", f"AI-{topup_id}")
        title, body = "ИИ-кредиты зачислены ✨", f"+{row.credits} кредитов. Можно создавать в ИИ-студии."
    else:
        title, body = "Пополнение не подтверждено", (f"Перевод по коду AI-{topup_id} не найден. Если вы оплатили — "
                                                     "напишите нам в WhatsApp, проверим.")
    await enqueue_notification(db, user_id=row.user_id, category="ai", key=f"ai-topup-{status}:{topup_id}",
                               title=title, body=body, path="/ai-studio")
    await db.commit()
    return f"Зачислено {row.credits} кредитов" if paid else "Отклонено, человеку пришло уведомление"


async def _person(db, user_id: str) -> tuple[str, str]:
    try:
        row = (await db.execute(text("SELECT name, phone FROM users WHERE id = :u"), {"u": user_id})).first()
    except Exception:
        await db.rollback()
        row = None
    return ((row.name or "") if row else ""), ((row.phone or "") if row else "")


def topup_buttons(topup_id: int) -> dict:
    return {"inline_keyboard": [[{"text": "✅ Деньги пришли", "callback_data": f"ai:p:{topup_id}"},
                                 {"text": "❌ Нет перевода", "callback_data": f"ai:r:{topup_id}"}]]}


async def notify_topup(db, topup: dict, user_id: str) -> None:
    from services.news_agent import approval_chat, bot_token, owner_send
    if not bot_token() or not approval_chat():
        return
    name, phone = await _person(db, user_id)
    body = (f"🤖 <b>ИИ-студия: пополнение {topup['code']}</b>\n{html.escape(name or 'Без имени')} · {html.escape(phone)}\n"
            f"Перевод на Kaspi: <b>{topup['amount']} ₸</b> → {topup['credits']} кредитов\n"
            "Проверьте перевод с этим кодом в комментарии и нажмите кнопку.")
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            await owner_send(client, TOPIC_TOPUP, "sendMessage", {"text": body, "parse_mode": "HTML",
                                                                   "reply_markup": topup_buttons(topup["id"])})
    except Exception as exc:
        logger.warning("[AIStudio] top-up card failed: %r", exc)


async def handle_callback(db, client: httpx.AsyncClient, data: str, chat_id: Any, message: dict) -> Optional[str]:
    from services.news_agent import tg
    match = re.fullmatch(r"ai:([pr]):(\d+)", data or "")
    if not match:
        return None
    topup_id, paid = int(match.group(2)), match.group(1) == "p"
    answer = await decide_topup(db, topup_id, paid)
    mark = "✅ Зачислено" if paid else "❌ Отклонено"
    try:
        await tg(client, "editMessageReplyMarkup", {"chat_id": chat_id, "message_id": message.get("message_id"),
                                                    "reply_markup": {"inline_keyboard": [[{"text": mark, "callback_data": "ai:x"}]]}})
    except Exception as exc:
        logger.info("[AIStudio] could not update the card: %r", exc)
    return answer


# ---------------- files ----------------
def _decode_image(data_url: str) -> bytes:
    match = re.match(r"^data:image/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$", str(data_url or "").strip())
    if not match:
        raise StudioError("Пришлите фото (JPG или PNG)")
    raw = base64.b64decode(match.group(2), validate=True)
    if len(raw) > MAX_UPLOAD_BYTES:
        raise StudioError("Фото слишком большое")
    try:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    except Exception:
        raise StudioError("Фото не читается — попробуйте другое") from None
    if min(img.size) < 300:
        raise StudioError("Фото слишком маленькое — нужно хотя бы 300 точек по короткой стороне")
    img.thumbnail((1600, 1600))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=88)
    return out.getvalue()


async def _store_file(db, user_id: str, kind: str, mime: str, data: bytes) -> str:
    key = secrets.token_hex(8)
    await db.execute(text("INSERT INTO ai_files (key, user_id, kind, mime, data, created_at) VALUES (:k, :u, :n, :m, :d, :t)"),
                     {"k": key, "u": user_id, "n": kind, "m": mime, "d": base64.b64encode(data).decode(), "t": now_iso()})
    return key


async def save_upload(db, user_id: str, data_url: str) -> str:
    raw = _decode_image(data_url)
    await ensure_tables(db)
    since = (now() - timedelta(days=1)).isoformat(timespec="seconds")
    count = await db.scalar(text("SELECT COUNT(*) FROM ai_files WHERE user_id = :u AND kind = 'input' AND created_at >= :s"),
                            {"u": user_id, "s": since})
    if (count or 0) >= UPLOADS_PER_DAY:
        raise StudioError("Слишком много фото за сутки — попробуйте завтра")
    key = await _store_file(db, user_id, "input", "image/jpeg", raw)
    await db.commit()
    return key


async def file_of(db, key: str) -> Optional[tuple[str, bytes, str]]:
    """(mime, bytes, owner) of a stored photo or result."""
    if not FILE_KEY_RE.match(key or ""):
        return None
    await ensure_tables(db)
    row = (await db.execute(text("SELECT mime, data, user_id FROM ai_files WHERE key = :k"), {"k": key})).first()
    return (row.mime, base64.b64decode(row.data), row.user_id) if row else None


# ---------------- orders ----------------
def _clean_text(value: Any, limit: int, field: str, required: bool = True) -> str:
    value = re.sub(r"\s+", " ", str(value or "")).strip()
    if required and not value:
        raise StudioError(f"Заполните поле «{field}»")
    if len(value) > limit:
        raise StudioError(f"«{field}» — не больше {limit} символов")
    if _BANNED.search(value):
        raise StudioError("Такие слова использовать нельзя")
    if re.search(r"https?://|www\.", value, re.I):
        raise StudioError("Ссылки в тексте не нужны")
    return value


def dm_script(params: dict) -> str:
    girl = params.get("gender") == "girl"
    name = params["name"]
    deed = DM_DEEDS[params["deed"]][1 if girl else 0]
    wish = f" Желаю тебе: {params['wish'].rstrip('.!')}!" if params.get("wish") else ""
    return (f"Здравствуй, {name}! Это я, Дедушка Мороз! Я всё знаю: в этом году ты {deed}. Молодец! "
            f"Скоро Новый год, и я уже готовлю для тебя подарок.{wish} Слушайся родителей, береги друзей "
            f"и всегда верь в чудо. С Новым годом, {name}!")


async def _validate(db, user_id: str, template: str, raw: dict) -> dict:
    if template == "ded_moroz":
        deed = raw.get("deed") if raw.get("deed") in DM_DEEDS else "kind"
        name = _clean_text(raw.get("name"), 30, "Имя ребёнка")
        if not re.fullmatch(r"[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі \-]+", name):
            raise StudioError("Имя — только буквами")
        return {"name": name, "gender": "girl" if raw.get("gender") == "girl" else "boy", "deed": deed,
                "wish": _clean_text(raw.get("wish"), 100, "Пожелание", required=False)}
    photo = raw.get("photo")
    owner = await db.scalar(text("SELECT user_id FROM ai_files WHERE key = :k AND kind = 'input'"), {"k": str(photo or "")})
    if owner != user_id:
        raise StudioError("Сначала загрузите фото")
    if not raw.get("consent"):
        raise StudioError("Подтвердите, что люди на фото согласны")
    if template == "card":
        return {"photo": photo, "style": raw.get("style") if raw.get("style") in CARD_STYLES else "snow",
                "caption": _clean_text(raw.get("caption") or "С Новым годом!", 40, "Надпись")}
    return {"photo": photo, "motion": raw.get("motion") if raw.get("motion") in ANIMATE_MOTIONS else "smile"}


async def _own_ref(db, user_id: str, key: Any) -> str:
    """A picture the resident uploaded or got here before — the start of an edit, an animation or an upscale."""
    owner = await db.scalar(text("SELECT user_id FROM ai_files WHERE key = :k"), {"k": str(key or "")})
    if owner != user_id:
        raise StudioError("Сначала загрузите фото")
    return str(key)


async def _validate_free(db, user_id: str, raw: dict, settings: dict) -> tuple[dict, int]:
    model = ai_models.MODELS.get(str(raw.get("model") or ""))
    if not model:
        raise StudioError("Выберите нейросеть")
    refs = [await _own_ref(db, user_id, k) for k in (raw.get("refs") or [])[:3] if k]
    if refs and not raw.get("consent"):
        raise StudioError("Подтвердите, что люди на фото согласны")
    if not refs and not model.text_endpoint:
        raise StudioError("Для этого инструмента нужно фото")
    if not model.ref_endpoint:
        refs = []
    prompt = _clean_text(raw.get("prompt"), 1500, "Запрос", required=model.kind != "upscale")
    if model.kind == "upscale":
        verdict = ai_prompt.Verdict(True, prompt_en="")
    else:
        verdict = await ai_prompt.check(prompt, bool(refs))
        if not verdict.ok:
            raise StudioError(verdict.reason)
    aspect = raw.get("aspect") if raw.get("aspect") in model.aspects else (model.aspects[0] if model.aspects else "")
    duration = int(raw.get("duration") or 0)
    duration = duration if duration in model.durations else (model.durations[0] if model.durations else 0)
    audio = bool(raw.get("audio")) and model.audio
    params = {"model": model.id, "prompt": prompt, "prompt_en": verdict.prompt_en, "aspect": aspect,
              "duration": duration, "audio": audio, "refs": refs}
    return params, ai_models.price(model, duration, audio, settings)


async def _validate_preset(db, user_id: str, raw: dict, settings: dict) -> tuple[dict, int]:
    preset = ai_presets.PRESETS.get(str(raw.get("preset") or ""))
    if not preset:
        raise StudioError("Такого шаблона нет")
    photo = await _own_ref(db, user_id, raw.get("photo"))
    if not raw.get("consent"):
        raise StudioError("Подтвердите, что люди на фото согласны")
    return {"preset": preset.id, "photo": photo}, ai_presets.price(preset, settings)


async def create_job(db, user_id: str, template: str, raw: dict, free: bool = False) -> dict:
    """Validate, take the credits and queue the generation. `free`: the owner's own tests."""
    if template not in TEMPLATES and template not in ("free", "preset"):
        raise StudioError("Такого шаблона нет")
    await ensure_tables(db)
    active = await db.scalar(text("SELECT COUNT(*) FROM ai_jobs WHERE user_id = :u AND status IN ('queued', 'running')"), {"u": user_id})
    if (active or 0) >= ACTIVE_JOBS:
        raise StudioError("Подождите, пока будут готовы прошлые заказы")
    settings = await get_settings(db)
    if template == "free":
        params, price = await _validate_free(db, user_id, raw or {}, settings)
    elif template == "preset":
        params, price = await _validate_preset(db, user_id, raw or {}, settings)
    else:
        params, price = await _validate(db, user_id, template, raw or {}), settings["prices"][template]
    cost = 0 if free else price
    stamp = now_iso()
    ref = f"job:{secrets.token_hex(4)}"
    if cost and not await _move(db, user_id, -cost, "order", ref):
        await db.rollback()
        raise StudioError(f"Не хватает кредитов: нужно {cost}, пополните баланс")
    await db.execute(text("INSERT INTO ai_jobs (user_id, template, params, status, stage, provider, cost, created_at, updated_at) "
                          "VALUES (:u, :t, :p, 'queued', 0, '{}', :c, :s, :s)"),
                     {"u": user_id, "t": template, "p": json.dumps(params, ensure_ascii=False), "c": cost, "s": stamp})
    job_id = await db.scalar(text("SELECT MAX(id) FROM ai_jobs WHERE user_id = :u AND created_at = :s"), {"u": user_id, "s": stamp})
    if cost:
        await db.execute(text("UPDATE ai_ledger SET ref = :r WHERE user_id = :u AND ref = :old"), {"r": f"job:{job_id}", "u": user_id, "old": ref})
    await db.commit()
    return await job_view(db, job_id)


def _meta(template: str, params: dict) -> tuple[str, str]:
    """(title, image|video) of a job."""
    if template == "preset":
        preset = ai_presets.PRESETS.get(params.get("preset"))
        return (preset.title, preset.kind) if preset else ("Шаблон", "image")
    if template == "free":
        model = ai_models.MODELS.get(params.get("model"), ai_models.MODELS["nano-banana"])
        return model.title, "video" if model.kind == "video" else "image"
    return TEMPLATES[template]["title"], TEMPLATES[template]["kind"]


def _progress(r) -> dict:
    """Where a running job is: its steps in words, the current one, and about how many seconds are left."""
    try:
        names = [name for name, _ in stages(r)]
    except (KeyError, ValueError):
        return {}
    if r.status not in ("queued", "running"):
        return {}
    left = sum(STAGE_SECONDS.get(n, 30) for n in names[r.stage:])
    return {"steps": [STAGE_RU.get(n, n) for n in names], "step": min(r.stage, len(names) - 1), "eta": left}


def _job_dict(r) -> dict:
    params = json.loads(r.params or "{}")
    title, kind = _meta(r.template, params)
    return {"id": r.id, "template": r.template, "title": title, "kind": kind, "status": r.status,
            "status_ru": STATUS_RU.get(r.status, r.status), "cost": r.cost, "result_url": r.result_url,
            "error": r.error if r.status == "failed" else None, "created_at": r.created_at,
            "params": {k: v for k, v in params.items() if k not in ("photo", "prompt_en")}, "progress": _progress(r)}


async def job_view(db, job_id: int) -> dict:
    row = (await db.execute(text("SELECT * FROM ai_jobs WHERE id = :i"), {"i": job_id})).first()
    return _job_dict(row) if row else {}


async def own_jobs(db, user_id: str, limit: int = 20) -> list[dict]:
    await ensure_tables(db)
    rows = (await db.execute(text("SELECT * FROM ai_jobs WHERE user_id = :u ORDER BY id DESC LIMIT :n"), {"u": user_id, "n": limit})).all()
    return [_job_dict(r) for r in rows]


def catalog(settings: dict) -> list[dict]:
    prices = settings["prices"]
    return [
        {"id": "ded_moroz", "title": TEMPLATES["ded_moroz"]["title"], "price": prices["ded_moroz"], "kind": "video",
         "about": "Дед Мороз сам назовёт ребёнка по имени и поздравит. Видео около 20 секунд.",
         "deeds": [{"id": k, "boy": v[0], "girl": v[1]} for k, v in DM_DEEDS.items()]},
        {"id": "animate", "title": TEMPLATES["animate"]["title"], "price": prices["animate"], "kind": "video",
         "about": "Люди на фото улыбаются и двигаются. Видео 5 секунд.", "motions": list(ANIMATE_MOTIONS)},
        {"id": "card", "title": TEMPLATES["card"]["title"], "price": prices["card"], "kind": "image",
         "about": "Ваше фото — праздничная открытка с надписью.", "styles": list(CARD_STYLES)},
    ]


# ---------------- generation ----------------
def _data_uri(mime: str, data: bytes) -> str:
    return f"data:{mime};base64,{base64.b64encode(data).decode()}"


def stages(job) -> list[tuple[str, str]]:
    """(stage name, fal endpoint) of each step of a job."""
    params = json.loads(job.params)
    if job.template == "preset":
        return ai_presets.PRESETS[params["preset"]].steps()
    if job.template != "free":
        return TEMPLATES[job.template]["steps"]
    model = ai_models.MODELS[params["model"]]
    return [(model.output, ai_models.endpoint(model, bool(params.get("refs"))))]


async def _arguments(db, job, stage_name: str, outputs: dict, settings: dict) -> dict:
    params = json.loads(job.params)
    if job.template == "free":
        refs = []
        for key in params.get("refs") or []:
            found = await file_of(db, key)
            if not found:
                raise fal_client.FalError("Фото заказа удалено")
            refs.append(_data_uri(found[0], found[1]))
        return ai_models.MODELS[params["model"]].build({**params, "refs": refs})
    if job.template == "preset":
        preset = ai_presets.PRESETS[params["preset"]]
        found = await file_of(db, params["photo"])
        if not found:
            raise fal_client.FalError("Фото заказа удалено")
        photo = _data_uri(found[0], found[1])
        if stage_name == "edit":
            return {"prompt": preset.edit, "image_urls": [photo], "num_images": 1, "output_format": "jpeg"}
        return {"prompt": preset.motion, "image_url": outputs.get("edit") or photo, "duration": "5"}
    if job.template == "ded_moroz":
        if stage_name == "voice":
            return {"text": dm_script(params), "voice": settings["dm_voice"], "language_code": "ru", "stability": 0.45}
        return {"image_url": _data_uri("image/jpeg", DED_MOROZ_IMAGE.read_bytes()), "audio_url": outputs["voice"],
                "prompt": "A kind Grandfather Frost warmly congratulates a child, smiles, nods gently, natural lively expression."}
    found = await file_of(db, params["photo"])
    if not found:
        raise fal_client.FalError("Фото заказа удалено")
    photo = _data_uri(found[0], found[1])
    if job.template == "card":
        return {"prompt": CARD_STYLES[params["style"]], "image_urls": [photo], "num_images": 1, "output_format": "jpeg"}
    return {"prompt": ANIMATE_MOTIONS[params["motion"]], "image_url": photo, "duration": "5"}


def _output_url(stage_name: str, output: dict) -> Optional[str]:
    field = {"voice": "audio", "video": "video", "edit": "images", "images": "images", "image": "image"}[stage_name]
    return fal_client.file_url(output, field)


def caption_card(image: bytes, caption: str) -> bytes:
    """The resident's words on the lower part of the card, white with a soft shadow."""
    img = Image.open(io.BytesIO(image)).convert("RGB")
    w, h = img.size
    size = max(28, w // 11)
    try:
        font = ImageFont.truetype(str(FONT), size)
    except OSError:
        font = ImageFont.load_default(size)
    draw = ImageDraw.Draw(img)
    while draw.textlength(caption, font=font) > w * 0.9 and size > 18:
        size -= 2
        font = ImageFont.truetype(str(FONT), size) if FONT.exists() else ImageFont.load_default(size)
    tw = draw.textlength(caption, font=font)
    x, y = (w - tw) / 2, h - size * 1.9
    shadow = Image.new("L", img.size, 0)
    ImageDraw.Draw(shadow).text((x, y + 3), caption, font=font, fill=200)
    shadow = shadow.filter(ImageFilter.GaussianBlur(max(3, size // 8)))
    img.paste((0, 0, 0), mask=shadow)
    draw = ImageDraw.Draw(img)
    draw.text((x, y), caption, font=font, fill=(255, 255, 255))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=90)
    return out.getvalue()


def _as_jpeg(data: bytes) -> bytes:
    """Results are kept and shown as JPEG whatever the model returned (PNG, WebP)."""
    try:
        img = Image.open(io.BytesIO(data))
        if img.format == "JPEG":
            return data
        out = io.BytesIO()
        img.convert("RGB").save(out, "JPEG", quality=92)
        return out.getvalue()
    except Exception:
        return data


async def _keep_video(client: httpx.AsyncClient, job_id: int, url: str) -> str:
    """A copy of the video on our Cloudinary, so it does not vanish with the provider's temporary link."""
    try:
        data = (await client.get(url, timeout=120)).content
        from services.storage import StorageService
        return await asyncio.to_thread(StorageService()._upload_cloudinary_bytes, f"ai-studio/job-{job_id}.mp4", data, "video/mp4")
    except Exception as exc:
        logger.info("[AIStudio] video kept at the provider only: %r", exc)
        return url


async def _finish(db, client: httpx.AsyncClient, job, outputs: dict) -> None:
    from services.user_notifications import enqueue_notification
    params = json.loads(job.params)
    final = stages(job)[-1][0]
    picture = None if final == "video" else outputs.get(final)
    if picture:
        image = (await client.get(picture, timeout=90)).content
        if job.template == "card":
            image = caption_card(image, params["caption"])
        key = await _store_file(db, job.user_id, "result", "image/jpeg", _as_jpeg(image))
        url = f"/api/v1/ai-studio/files/{key}.jpg"
    else:
        url = await _keep_video(client, job.id, outputs["video"])
    await db.execute(text("UPDATE ai_jobs SET status = 'done', result_url = :r, provider = :p, updated_at = :t WHERE id = :i"),
                     {"r": url, "p": json.dumps({"outputs": outputs}), "t": now_iso(), "i": job.id})
    title = _meta(job.template, params)[0]
    await enqueue_notification(db, user_id=job.user_id, category="ai", key=f"ai-done:{job.id}",
                               title=f"Готово: {title} ✨", body="Откройте ИИ-студию, чтобы посмотреть и скачать.", path="/ai-studio")
    await db.commit()
    await _owner_note(db, TOPIC_REPORT, f"🤖 ИИ-студия: готово «{title}» №{job.id}, списано {job.cost} ₸")


async def _fail(db, job, reason: str) -> None:
    from services.user_notifications import enqueue_notification
    claimed = (await db.execute(text("UPDATE ai_jobs SET status = 'failed', error = :e, updated_at = :t WHERE id = :i "
                                     "AND status IN ('queued', 'running')"), {"e": reason[:300], "t": now_iso(), "i": job.id})).rowcount
    if not claimed:
        return
    if job.cost:
        await _move(db, job.user_id, job.cost, "refund", f"job:{job.id}")
    await enqueue_notification(db, user_id=job.user_id, category="ai", key=f"ai-failed:{job.id}",
                               title="ИИ-студия: не получилось", path="/ai-studio",
                               body=("Кредиты вернулись на баланс. " if job.cost else "") + "Попробуйте другое фото или чуть позже.")
    await db.commit()
    logger.warning("[AIStudio] job %s failed: %s", job.id, reason)


async def _owner_note(db, topic: str, body: str, html_mode: bool = False) -> None:
    from services.news_agent import approval_chat, bot_token, owner_send
    if not bot_token() or not approval_chat():
        return
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            await owner_send(client, topic, "sendMessage", {"text": body, **({"parse_mode": "HTML"} if html_mode else {})})
    except Exception as exc:
        logger.info("[AIStudio] owner note failed: %r", exc)


async def _alert_once(db, key: str, body: str) -> None:
    last = _last_alert.get(key)
    if last and now() - last < timedelta(hours=1):
        return
    _last_alert[key] = now()
    await _owner_note(db, TOPIC_ALERT, body)


async def step(db, client: httpx.AsyncClient, job, settings: dict) -> None:
    """Move one job forward: send its current stage to fal, or check it, or take its result."""
    state = json.loads(job.provider or "{}")
    outputs = state.get("outputs", {})
    steps = stages(job)
    stage_name, endpoint = steps[job.stage]
    stamp = now_iso()
    try:
        if not state.get("status_url"):
            sent = await fal_client.submit(client, endpoint, await _arguments(db, job, stage_name, outputs, settings))
            state = {"outputs": outputs, "status_url": sent.status_url, "response_url": sent.response_url, "since": stamp}
            await db.execute(text("UPDATE ai_jobs SET status = 'running', provider = :p, updated_at = :t WHERE id = :i"),
                             {"p": json.dumps(state), "t": stamp, "i": job.id})
            await db.commit()
            return
        if await fal_client.status(client, state["status_url"]) != "COMPLETED":
            if now() - datetime.fromisoformat(state["since"]) > STAGE_TIMEOUT:
                await _fail(db, job, "Генерация не уложилась во время")
            return
        url = _output_url(stage_name, await fal_client.result(client, state["response_url"]))
        if not url:
            await _fail(db, job, "Сервис не вернул результат (возможно, фото не прошло проверку безопасности)")
            return
        outputs[stage_name] = url
        if job.stage + 1 < len(steps):
            await db.execute(text("UPDATE ai_jobs SET stage = stage + 1, provider = :p, updated_at = :t WHERE id = :i"),
                             {"p": json.dumps({"outputs": outputs}), "t": stamp, "i": job.id})
            await db.commit()
            return
        await _finish(db, client, job, outputs)
    except fal_client.FalError as exc:
        await db.rollback()
        if exc.out_of_money:
            await _alert_once(db, "fal-money", "⚠️ ИИ-студия: на fal.ai закончились деньги — пополните баланс, заказы ждут.")
            return  # the job waits for the top-up
        await _fail(db, job, str(exc))
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        await db.rollback()
        state["errors"] = int(state.get("errors", 0)) + 1
        if state["errors"] >= MAX_POLL_ERRORS:
            await _fail(db, job, f"Связь с сервисом: {exc!r}")
            return
        await db.execute(text("UPDATE ai_jobs SET provider = :p WHERE id = :i"), {"p": json.dumps(state), "i": job.id})
        await db.commit()


async def tick(db, client: httpx.AsyncClient) -> int:
    await ensure_tables(db)
    rows = (await db.execute(text("SELECT * FROM ai_jobs WHERE status IN ('queued', 'running') ORDER BY id LIMIT 10"))).all()
    if not rows:
        return 0
    settings = await get_settings(db)
    for job in rows:
        await step(db, client, job, settings)
    return len(rows)


async def cleanup(db) -> None:
    """Residents' photos are kept a week, finished cards a month."""
    await ensure_tables(db)
    for kind, keep in (("input", KEEP_INPUTS), ("result", KEEP_RESULTS)):
        await db.execute(text("DELETE FROM ai_files WHERE kind = :k AND created_at < :c"),
                         {"k": kind, "c": (now() - keep).isoformat(timespec="seconds")})
    await db.commit()


async def run_forever(session_maker, every: float = 6.0) -> None:
    from core.deploy_safety import external_side_effects_allowed
    last_cleanup = None
    async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
        while True:
            try:
                if fal_client.enabled() and external_side_effects_allowed():
                    async with session_maker() as db:
                        await tick(db, client)
                if not last_cleanup or now() - last_cleanup > timedelta(hours=6):
                    async with session_maker() as db:
                        await cleanup(db)
                    last_cleanup = now()
                if external_side_effects_allowed():
                    async with session_maker() as db:
                        await evening_report(db)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("[AIStudio] loop error: %r", exc)
            await asyncio.sleep(every)


async def preset_uses(db) -> dict[str, int]:
    """How many finished works each template has — the counter and the «Хит» mark on its card."""
    await ensure_tables(db)
    rows = (await db.execute(text("SELECT params FROM ai_jobs WHERE template = 'preset' AND status = 'done'"))).all()
    uses: dict[str, int] = {}
    for (raw,) in rows:
        preset = json.loads(raw or "{}").get("preset")
        if preset:
            uses[preset] = uses.get(preset, 0) + 1
    return uses


async def day_stats(db, since: str) -> dict:
    """Numbers for the owner's report from a moment on (ISO time)."""
    await ensure_tables(db)
    q = lambda sql: db.execute(text(sql), {"s": since})
    jobs = (await q("SELECT status, COUNT(*) AS n, COALESCE(SUM(cost), 0) AS c FROM ai_jobs WHERE created_at >= :s GROUP BY status")).all()
    paid = (await q("SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS a FROM ai_topups WHERE status = 'paid' AND decided_at >= :s")).first()
    newcomers = await db.scalar(text("SELECT COUNT(*) FROM ai_ledger WHERE reason = 'welcome' AND created_at >= :s"), {"s": since})
    people = await db.scalar(text("SELECT COUNT(DISTINCT user_id) FROM ai_jobs WHERE created_at >= :s"), {"s": since})
    top = (await q("SELECT template, params FROM ai_jobs WHERE status = 'done' AND created_at >= :s")).all()
    titles: dict[str, int] = {}
    for row in top:
        title = _meta(row.template, json.loads(row.params or "{}"))[0]
        titles[title] = titles.get(title, 0) + 1
    by = {r.status: (r.n, r.c) for r in jobs}
    return {"done": by.get("done", (0, 0))[0], "failed": by.get("failed", (0, 0))[0], "spent": by.get("done", (0, 0))[1],
            "topups": paid.n or 0, "revenue": paid.a or 0, "newcomers": newcomers or 0, "people": people or 0,
            "top": sorted(titles.items(), key=lambda kv: -kv[1])[:3]}


def _n(value: int) -> str:
    return f"{value:,}".replace(",", " ")


def stats_text(title: str, st: dict) -> str:
    top = ", ".join(f"{name} — {n}" for name, n in st["top"]) or "—"
    return (f"🤖 <b>ИИ-студия: {title}</b>\n"
            f"Готово работ: {st['done']}, не получилось: {st['failed']}\n"
            f"Людей создавали: {st['people']}, новых (подарок): {st['newcomers']}\n"
            f"Пополнений: {st['topups']} на {_n(st['revenue'])} ₸\n"
            f"Списано кредитов за работы: {_n(st['spent'])}\n"
            f"Чаще всего: {html.escape(top)}")


async def evening_report(db) -> bool:
    """Once a day after 21:00 Almaty time: the day in numbers to the owner's «reports» topic."""
    moment = now()
    settings = await get_settings(db)
    today = moment.date().isoformat()
    if moment.hour < 21 or settings["last_report"] == today:
        return False
    await save_settings(db, {"last_report": today})
    st = await day_stats(db, moment.replace(hour=0, minute=0, second=0).isoformat(timespec="seconds"))
    if st["done"] or st["failed"] or st["topups"] or st["newcomers"]:
        await _owner_note(db, TOPIC_REPORT, stats_text("итоги дня", st), html_mode=True)
    return True


# ---------------- owner ----------------
async def set_cover(db, preset_id: str, job_id: int) -> dict:
    """The owner's finished example becomes the template's card picture; a stored picture is kept for good."""
    if preset_id not in ai_presets.PRESETS:
        raise StudioError("Такого шаблона нет")
    row = (await db.execute(text("SELECT * FROM ai_jobs WHERE id = :i AND status = 'done'"), {"i": job_id})).first()
    if not row or not row.result_url:
        raise StudioError("Сначала дождитесь готового результата")
    url = row.result_url
    match = re.search(r"/files/([0-9a-f]{16})\.jpg$", url)
    if match:
        await db.execute(text("UPDATE ai_files SET kind = 'cover' WHERE key = :k"), {"k": match.group(1)})
    settings = await get_settings(db)
    return await save_settings(db, {"covers": {**settings["covers"], preset_id: url}})


async def admin_view(db) -> dict:
    await ensure_tables(db)
    settings = await get_settings(db)
    jobs = (await db.execute(text("SELECT status, COUNT(*) AS n, COALESCE(SUM(cost), 0) AS s FROM ai_jobs GROUP BY status"))).all()
    topups = (await db.execute(text("SELECT status, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS s FROM ai_topups GROUP BY status"))).all()
    return {"settings": settings, "provider_ready": fal_client.enabled(),
            "jobs": {r.status: {"count": r.n, "credits": r.s} for r in jobs},
            "topups": {r.status: {"count": r.n, "amount": r.s} for r in topups}}
