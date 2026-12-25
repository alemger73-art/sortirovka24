"""A resident's free prompt before it goes to a model: is it allowed in a family district studio, and in English.

Claude (ANTHROPIC_API_KEY) answers both in one call. Without the key the studio only takes prompts that pass the
word list, unchanged — the models understand Russian, just a little worse.
"""
from __future__ import annotations

import json
import logging
import os
import re
from dataclasses import dataclass

import httpx

logger = logging.getLogger(__name__)

RULES = """You check prompts for a public AI image/video studio of a residential district website in Kazakhstan, used by families.
REFUSE when the prompt asks for: nudity or sexual content of anyone; anything sexual, suggestive or romantic involving minors;
gore, cruelty, weapons used on people, self-harm; drugs; hate or humiliation of a nation, religion or person;
a real, named person (politicians, celebrities, officials) or making a real person say or do things (deepfakes);
election or political campaigning; fake documents, money, logos or brands passed off as real; news-like fake events.
ALLOW everything else: art, fantasy, animals, people in general, the user's own photo edits, holidays, ads for their business.
Reply ONLY with JSON: {"ok": true|false, "reason": "<if refused: one short sentence in Russian for the user>",
"prompt_en": "<if ok: the prompt rewritten in clear English for an image/video model, keeping every detail the user asked for,
adding nothing new except obvious quality words>"}"""

_BANNED = re.compile(r"(ху[йияеё]|пизд|еба[лнт]|ёба|бля[дт]|муда|пидор|залуп|гандон|шлюх|порн|голая|голый|обнаж|секс|nude|naked|porn|sex|"
                     r"наркот|кокаин|героин|убий|расчлен|токаев|назарбаев|путин|зеленск|трамп)", re.I)


@dataclass
class Verdict:
    ok: bool
    reason: str = ""
    prompt_en: str = ""


async def check(prompt: str, with_photo: bool, client: httpx.AsyncClient | None = None) -> Verdict:
    if _BANNED.search(prompt):
        return Verdict(False, "Такой запрос в студии нельзя — попробуйте описать иначе.")
    key = (os.getenv("ANTHROPIC_API_KEY") or "").strip()
    if not key:
        return Verdict(True, prompt_en=prompt)
    note = "The user also attached their own photo to edit or animate." if with_photo else ""
    own = client is None
    client = client or httpx.AsyncClient(timeout=40)
    try:
        r = await client.post("https://api.anthropic.com/v1/messages", timeout=40,
                              headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                              json={"model": os.getenv("AI_STUDIO_CHECK_MODEL", "claude-haiku-5-5"), "max_tokens": 600, "system": RULES,
                                    "messages": [{"role": "user", "content": f"{note}\nPrompt:\n{prompt}"}]})
        r.raise_for_status()
        reply = "".join(b.get("text", "") for b in r.json().get("content", []) if b.get("type") == "text")
        data = json.loads(reply[reply.find("{"): reply.rfind("}") + 1])
    except Exception as exc:
        logger.warning("[AIStudio] prompt check unavailable: %r", exc)
        return Verdict(True, prompt_en=prompt)   # the word list passed; the provider's own safety check still runs
    finally:
        if own:
            await client.aclose()
    if not data.get("ok"):
        return Verdict(False, str(data.get("reason") or "Такой запрос в студии нельзя.")[:200])
    return Verdict(True, prompt_en=str(data.get("prompt_en") or prompt)[:2000])


IMPROVE = """You help residents of a small district write prompts for an AI {kind} generator. Rewrite the user's idea in Russian as
one vivid, concrete prompt of 1–3 sentences: subject, setting, light, mood, camera{motion}. Keep everything they asked for, invent no real
people, brands or text on signs, keep it family-friendly. Reply with the prompt only, no quotes, no comments."""


async def improve(idea: str, kind: str, client: httpx.AsyncClient | None = None) -> str:
    """A richer prompt from a short idea; the idea itself when Claude is not reachable or the idea is not allowed."""
    if _BANNED.search(idea):
        return idea
    key = (os.getenv("ANTHROPIC_API_KEY") or "").strip()
    if not key:
        return idea
    system = IMPROVE.format(kind="video" if kind == "video" else "image",
                            motion=", what moves and how the camera moves" if kind == "video" else "")
    own = client is None
    client = client or httpx.AsyncClient(timeout=30)
    try:
        r = await client.post("https://api.anthropic.com/v1/messages", timeout=30,
                              headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                              json={"model": os.getenv("AI_STUDIO_CHECK_MODEL", "claude-haiku-5-5"), "max_tokens": 400, "system": system,
                                    "messages": [{"role": "user", "content": idea}]})
        r.raise_for_status()
        better = "".join(b.get("text", "") for b in r.json().get("content", []) if b.get("type") == "text").strip().strip('"«»')
        return better[:1500] or idea
    except Exception as exc:
        logger.warning("[AIStudio] prompt improve unavailable: %r", exc)
        return idea
    finally:
        if own:
            await client.aclose()
