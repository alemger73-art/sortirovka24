"""S24 AI Studio catalogue and quotes. No provider requests or payments here."""
from dataclasses import asdict, dataclass

from pydantic import BaseModel, Field, field_validator


@dataclass(frozen=True)
class Style:
    id: str
    ru: str
    kz: str


@dataclass(frozen=True)
class Service:
    id: str
    title_ru: str
    title_kz: str
    description_ru: str
    description_kz: str
    price_kzt: int
    media: str
    reference_required: bool
    duration_seconds: int | None
    model: str
    styles: tuple[Style, ...]


STYLES = {
    "studio": Style("studio", "Студийный", "Студиялық"),
    "luxury": Style("luxury", "Премиум", "Премиум"),
    "winter": Style("winter", "Зимний", "Қысқы"),
    "business": Style("business", "Деловой", "Іскерлік"),
    "natural": Style("natural", "Естественный", "Табиғи"),
    "restore": Style("restore", "Восстановление", "Қалпына келтіру"),
    "clean": Style("clean", "Чистый фон", "Таза фон"),
    "cinema": Style("cinema", "Кинематографичный", "Кинематографиялық"),
    "dynamic": Style("dynamic", "Динамичный", "Динамикалық"),
    "birthday": Style("birthday", "День рождения", "Туған күн"),
    "new_year": Style("new_year", "Новый год", "Жаңа жыл"),
    "warm": Style("warm", "Душевный", "Жылы"),
}


def styles(*keys: str) -> tuple[Style, ...]:
    return tuple(STYLES[k] for k in keys)


SERVICES = (
    Service("image", "Создать изображение", "Сурет жасау", "Любая идея по описанию", "Сипаттама бойынша кез келген идея", 390, "image", False, None, "Seedream 4", styles("studio", "cinema", "natural")),
    Service("photoshoot", "ИИ-фотосессия", "ЖИ фотосессиясы", "Новый образ из вашей фотографии", "Фотосуретіңізден жаңа бейне", 490, "image", True, None, "Seedream 4 Edit", styles("luxury", "winter", "business", "studio")),
    Service("retouch", "Обработка фото", "Фото өңдеу", "Ретушь и восстановление", "Ретушь және қалпына келтіру", 390, "image", True, None, "Seedream 4 Edit", styles("natural", "restore", "clean")),
    Service("product", "Карточка товара", "Тауар карточкасы", "Фото для каталога и рекламы", "Каталог пен жарнамаға фото", 490, "image", True, None, "Seedream 4 Edit", styles("clean", "luxury", "studio")),
    Service("animate", "Оживить фото", "Фотосуретті жандандыру", "Пять секунд живого движения", "Бес секундтық қозғалыс", 990, "video", True, 5, "Kling 4 Flash", styles("natural", "cinema")),
    Service("ad", "Рекламное видео", "Жарнамалық видео", "Короткий ролик для бизнеса", "Бизнеске арналған қысқа ролик", 2990, "video", False, 10, "Kling 4 Flash", styles("cinema", "dynamic", "luxury")),
    Service("greeting", "Видеопоздравление", "Бейнеқұттықтау", "Персональное поздравление с голосом", "Дауыспен жеке құттықтау", 1490, "video", False, 10, "ElevenLabs + H3 Max Lip Sync", styles("birthday", "new_year", "warm")),
)
CATALOG = {s.id: s for s in SERVICES}
MAX_DRAFTS = 30


class DraftInput(BaseModel):
    service_id: str = Field(min_length=1, max_length=32)
    style_id: str = Field(min_length=1, max_length=32)
    description: str = Field(default="", max_length=1200)
    reference_present: bool = False
    reference_consent: bool = False

    @field_validator("description", mode="before")
    @classmethod
    def strip_description(cls, value):
        return value.strip() if isinstance(value, str) else value


def catalogue() -> dict:
    return {
        "mode": "preview",
        "payments_enabled": False,
        "generation_enabled": False,
        "currency": "KZT",
        "services": [asdict(s) for s in SERVICES],
    }


def validate_draft(data: DraftInput) -> Service:
    service = CATALOG.get(data.service_id)
    if service is None:
        raise ValueError("unknown_service")
    if data.style_id not in {style.id for style in service.styles}:
        raise ValueError("unknown_style")
    if service.reference_required and not data.reference_present:
        raise ValueError("reference_required")
    if data.reference_present and not data.reference_consent:
        raise ValueError("reference_consent_required")
    if data.service_id in {"image", "ad", "greeting"} and len(data.description) < 3:
        raise ValueError("description_required")
    return service
