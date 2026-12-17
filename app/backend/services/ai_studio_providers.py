"""Server-only provider adapters for the later paid-order worker.

Not called by any public or preview endpoint. Keep AI_STUDIO_LIVE_ENABLED false
until a durable payment/dispatch worker and media protections are installed.
"""
import os
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx

from services.ai_studio import DraftInput, validate_draft

SEEDREAM = "fal-ai/bytedance/seedream/v4/text-to-image"
SEEDREAM_EDIT = "fal-ai/bytedance/seedream/v4/edit"
KLING_IMAGE = "kling/v4/flash/image-to-video"
KLING_TEXT = "kling/v4/flash/text-to-video"
LIP_SYNC = "minimax/h3-max/lip-sync/image-to-video"

STYLE_PROMPTS = {
    "studio": "Professional studio lighting, polished composition.",
    "luxury": "Refined premium editorial lighting and clean details.",
    "winter": "Natural winter atmosphere and soft winter light.",
    "business": "Professional business portrait, restrained background.",
    "natural": "Natural colors, authentic lighting and realistic details.",
    "restore": "Restore photograph damage while preserving original identity and details.",
    "clean": "Clean neutral background and clear subject separation.",
    "cinema": "Cinematic composition, controlled camera and realistic movement.",
    "dynamic": "Energetic but coherent camera motion; realistic product presentation.",
    "birthday": "Warm celebratory birthday mood.",
    "new_year": "Festive New Year atmosphere.",
    "warm": "Warm, personal greeting.",
}


@dataclass(frozen=True)
class ProviderRequest:
    endpoint: str
    payload: dict


def _approved_media_url(url: str | None, allowed_hosts: frozenset[str]) -> str:
    """Use only short-lived HTTPS URLs minted by our validated media service."""
    parsed = urlsplit(url or "")
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
            or parsed.hostname.lower() not in allowed_hosts or parsed.fragment
            or parsed.port not in (None, 443)):
        raise ValueError("unapproved_media_url")
    return url or ""


def build_fal_request(data: DraftInput, *, image_url: str | None = None,
                      audio_url: str | None = None, audio_seconds: float | None = None,
                      allowed_media_hosts: frozenset[str] = frozenset()) -> ProviderRequest:
    """Build a fixed, single-output request; the caller must verify rights and payment.

    No raw customer-supplied URLs may reach Fal. The caller supplies verified
    storage URLs and measured audio duration, not values from client JSON.
    """
    service = validate_draft(data)
    style_prompt = STYLE_PROMPTS[data.style_id]
    prompt = f"{style_prompt} {data.description}".strip()
    if data.reference_present != bool(image_url) and service.id != "greeting":
        raise ValueError("reference_mismatch")
    if image_url:
        image_url = _approved_media_url(image_url, allowed_media_hosts)
    if service.id == "image":
        if image_url:
            raise ValueError("reference_not_supported")
        return ProviderRequest(SEEDREAM, {"prompt": prompt, "num_images": 1,
            "max_images": 1, "enable_safety_checker": True})
    if service.id in {"photoshoot", "retouch", "product"}:
        preserve = ("Preserve identity and facial features; change only the requested details. "
                    if service.id != "product" else "Preserve the exact product shape, brand and label. ")
        return ProviderRequest(SEEDREAM_EDIT, {"prompt": preserve + prompt,
            "image_urls": [image_url], "num_images": 1, "max_images": 1,
            "enable_safety_checker": True})
    if service.id in {"animate", "ad"}:
        payload = {"prompt": prompt, "duration": service.duration_seconds, "resolution": "720p"}
        if image_url:
            payload["start_image_url"] = image_url
            return ProviderRequest(KLING_IMAGE, payload)
        payload["aspect_ratio"] = "9:16"
        return ProviderRequest(KLING_TEXT, payload)
    # Greeting uses an authorised photo or S24-owned character image, plus TTS.
    if not image_url or not audio_url or audio_seconds is None or not 5 <= audio_seconds <= 10:
        raise ValueError("greeting_media_or_duration_invalid")
    return ProviderRequest(LIP_SYNC, {
        "image_url": image_url,
        "audio_url": _approved_media_url(audio_url, allowed_media_hosts),
        "resolution": "768P", "enable_safety_checker": True,
    })


def _live_key(name: str) -> str:
    if os.getenv("AI_STUDIO_LIVE_ENABLED") != "1" or os.getenv("EXTERNAL_SIDE_EFFECTS") == "disabled":
        raise RuntimeError("studio_live_disabled")
    key = os.getenv(name, "").strip()
    if not key:
        raise RuntimeError("studio_provider_not_configured")
    return key


def provider_configuration() -> dict[str, bool]:
    """Safe admin indicators; never returns keys or turns on live calls."""
    return {"fal_key_configured": bool(os.getenv("FAL_KEY", "").strip()),
            "elevenlabs_key_configured": bool(os.getenv("ELEVENLABS_API_KEY", "").strip()),
            "live_flag": os.getenv("AI_STUDIO_LIVE_ENABLED") == "1"}


def _queue_url(url: str) -> str:
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or parsed.hostname != "queue.fal.run"
            or parsed.username or parsed.password or parsed.port not in (None, 443)
            or parsed.fragment):
        raise ValueError("invalid_queue_url")
    return url


async def submit_fal(request: ProviderRequest, *, client: httpx.AsyncClient) -> dict:
    """Paid worker only; never automatically retry a POST with uncertain outcome."""
    key = _live_key("FAL_KEY")
    if request.endpoint not in {SEEDREAM, SEEDREAM_EDIT, KLING_IMAGE, KLING_TEXT, LIP_SYNC}:
        raise ValueError("invalid_endpoint")
    response = await client.post(
        f"https://queue.fal.run/{request.endpoint}", json=request.payload,
        headers={"Authorization": f"Key {key}"},
        timeout=30, follow_redirects=False,
    )
    response.raise_for_status()
    result = response.json()
    return {"request_id": result["request_id"],
            "status_url": _queue_url(result["status_url"]),
            "response_url": _queue_url(result["response_url"])}


async def read_fal(url: str, *, client: httpx.AsyncClient) -> dict:
    key = _live_key("FAL_KEY")
    response = await client.get(_queue_url(url), headers={"Authorization": f"Key {key}"},
                                timeout=30, follow_redirects=False)
    response.raise_for_status()
    return response.json()


async def create_greeting_voice(text: str, voice_id: str, *, client: httpx.AsyncClient) -> bytes:
    """Return a short TTS asset; worker must measure duration before lip sync."""
    key = _live_key("ELEVENLABS_API_KEY")
    allowed = {v.strip() for v in os.getenv("AI_STUDIO_VOICE_IDS", "").split(",") if v.strip()}
    if voice_id not in allowed or not voice_id.isalnum() or not 3 <= len(text.strip()) <= 160:
        raise ValueError("unapproved_voice_or_text_length")
    response = await client.post(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}",
        headers={"xi-api-key": key}, json={"text": text.strip(), "model_id": "eleven_multilingual_v2"},
        timeout=30, follow_redirects=False,
    )
    response.raise_for_status()
    return response.content
