"""The studio's models at fal.ai: what each takes, what it costs us, and the price in credits.

A model has a text-to-X endpoint and, where it can start from a picture, a reference endpoint. Our cost is in US
dollars from fal's price list; the resident's price is that cost × the exchange rate × the markup from the settings,
rounded up to 10 credits (1 credit = 1 ₸).
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Callable, Optional

ASPECTS_IMAGE = ("1:1", "4:5", "9:16", "16:9", "3:4", "4:3")
SEEDREAM_SIZES = {"1:1": "square_hd", "4:5": "portrait_4_3", "3:4": "portrait_4_3", "9:16": "portrait_16_9",
                  "16:9": "landscape_16_9", "4:3": "landscape_4_3"}


@dataclass(frozen=True)
class Model:
    id: str
    title: str
    kind: str                     # image | video | upscale
    about: str
    text_endpoint: Optional[str]
    ref_endpoint: Optional[str]   # starts from the resident's picture
    aspects: tuple[str, ...] = ()
    durations: tuple[int, ...] = ()
    audio: bool = False
    usd: Callable[[int, bool], float] = lambda seconds, audio: 0.0
    build: Callable[[dict], dict] = lambda p: {}
    output: str = "images"
    tags: tuple[str, ...] = field(default=())


def _nano(p: dict) -> dict:
    args = {"prompt": p["prompt_en"], "num_images": 1, "output_format": "jpeg"}
    if p.get("refs"):
        return {**args, "image_urls": p["refs"]}
    return {**args, "aspect_ratio": p["aspect"]}


def _seedream(p: dict) -> dict:
    args = {"prompt": p["prompt_en"], "num_images": 1, "image_size": SEEDREAM_SIZES.get(p["aspect"], "square_hd")}
    return {**args, "image_urls": p["refs"]} if p.get("refs") else args


def _flux(p: dict) -> dict:
    args = {"prompt": p["prompt_en"], "num_images": 1, "aspect_ratio": p["aspect"], "output_format": "jpeg", "safety_tolerance": "2"}
    return {**args, "image_url": p["refs"][0], "image_prompt_strength": 0.3} if p.get("refs") else args


def _kling(p: dict) -> dict:
    args = {"prompt": p["prompt_en"], "duration": str(p["duration"])}
    return {**args, "image_url": p["refs"][0]} if p.get("refs") else {**args, "aspect_ratio": p["aspect"]}


def _veo(p: dict) -> dict:
    args = {"prompt": p["prompt_en"], "duration": f"{p['duration']}s", "resolution": "720p", "generate_audio": bool(p.get("audio"))}
    return {**args, "image_url": p["refs"][0], "aspect_ratio": "auto"} if p.get("refs") else {**args, "aspect_ratio": p["aspect"]}


def _hailuo(p: dict) -> dict:
    args = {"prompt": p["prompt_en"], "duration": str(p["duration"]), "prompt_optimizer": True}
    return {**args, "image_url": p["refs"][0], "resolution": "768P"} if p.get("refs") else args


def _upscale(p: dict) -> dict:
    return {"image_url": p["refs"][0], "upscale_factor": 2, "prompt": p.get("prompt_en") or "masterpiece, best quality, highres"}


MODELS: dict[str, Model] = {m.id: m for m in (
    Model("nano-banana", "Nano Banana", "image", "Google. Лучше всех понимает запрос и меняет ваше фото по описанию.",
          "fal-ai/nano-banana", "fal-ai/nano-banana/edit", ASPECTS_IMAGE, usd=lambda s, a: 0.039, build=_nano, tags=("Правка фото",)),
    Model("seedream", "Seedream 4", "image", "ByteDance. Фотореализм и чёткие детали, до 2K.",
          "fal-ai/bytedance/seedream/v4/text-to-image", "fal-ai/bytedance/seedream/v4/edit", ASPECTS_IMAGE,
          usd=lambda s, a: 0.03, build=_seedream),
    Model("flux-ultra", "FLUX 1.1 Ultra", "image", "Black Forest Labs. Художественный стиль, высокое разрешение.",
          "fal-ai/flux-pro/v1.1-ultra", "fal-ai/flux-pro/v1.1-ultra", ASPECTS_IMAGE, usd=lambda s, a: 0.06, build=_flux),
    Model("kling", "Kling 2.5 Turbo", "video", "Плавное кино-движение. Из текста или оживить фото.",
          "fal-ai/kling-video/v2.5-turbo/pro/text-to-video", "fal-ai/kling-video/v2.5-turbo/pro/image-to-video",
          ("9:16", "16:9", "1:1"), (5, 10), usd=lambda s, a: 0.07 * s, build=_kling, output="video", tags=("Хит",)),
    Model("veo", "Veo 3.1 Fast", "video", "Google. Видео сразу со звуком и голосами.",
          "fal-ai/veo3.1/fast", "fal-ai/veo3.1/fast/image-to-video", ("9:16", "16:9"), (4, 6, 8), audio=True,
          usd=lambda s, a: (0.15 if a else 0.10) * s, build=_veo, output="video", tags=("Со звуком",)),
    Model("hailuo", "Hailuo 02", "video", "MiniMax. Недорого, хорошая физика движения.",
          "fal-ai/minimax/hailuo-02/standard/text-to-video", "fal-ai/minimax/hailuo-02/standard/image-to-video",
          (), (6, 10), usd=lambda s, a: 0.045 * s, build=_hailuo, output="video", tags=("Дёшево",)),
    Model("upscale", "Улучшить качество ×2", "upscale", "Увеличит фото в 2 раза и прорисует детали.",
          None, "fal-ai/clarity-upscaler", usd=lambda s, a: 0.05, build=_upscale, output="image"),
)}


def price(model: Model, seconds: int, audio: bool, settings: dict) -> int:
    credits = model.usd(seconds, audio) * float(settings["usd_rate"]) * float(settings["markup"])
    return max(10, int(math.ceil(credits / 10.0)) * 10)


def endpoint(model: Model, with_ref: bool) -> str:
    return (model.ref_endpoint if with_ref else model.text_endpoint) or model.ref_endpoint or ""


def public_catalog(settings: dict) -> list[dict[str, Any]]:
    out = []
    for m in MODELS.values():
        durations = list(m.durations) or [0]
        out.append({"id": m.id, "title": m.title, "kind": m.kind, "about": m.about, "aspects": list(m.aspects),
                    "durations": list(m.durations), "audio": m.audio, "tags": list(m.tags),
                    "text": bool(m.text_endpoint), "ref": bool(m.ref_endpoint),
                    "prices": {str(d): {"silent": price(m, d, False, settings), "audio": price(m, d, True, settings)} for d in durations}})
    return out
