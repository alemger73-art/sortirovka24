"""fal.ai queue API: submit a generation, ask how it goes, take the result (one FAL_KEY for every model).

A request is identified by the status and response URLs fal returns on submit, so a restart of the site
does not lose a generation that is still running.
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any, Optional

import httpx

QUEUE = "https://queue.fal.run"


class FalError(RuntimeError):
    """The provider refused or failed a request; `out_of_money` marks an empty fal balance."""

    def __init__(self, message: str, out_of_money: bool = False):
        super().__init__(message)
        self.out_of_money = out_of_money


@dataclass
class Submitted:
    request_id: str
    status_url: str
    response_url: str


def api_key() -> str:
    return (os.getenv("FAL_KEY") or "").strip()


def enabled() -> bool:
    return bool(api_key())


def _headers() -> dict[str, str]:
    return {"Authorization": f"Key {api_key()}", "Content-Type": "application/json"}


def _raise_for(response: httpx.Response) -> None:
    if response.status_code < 400:
        return
    body = response.text[:300]
    broke = response.status_code in (402, 403) and any(w in body.lower() for w in ("balance", "credit", "billing", "locked", "exhausted"))
    raise FalError(f"fal {response.status_code}: {body}", out_of_money=broke)


async def submit(client: httpx.AsyncClient, endpoint: str, arguments: dict[str, Any]) -> Submitted:
    response = await client.post(f"{QUEUE}/{endpoint}", json=arguments, headers=_headers(), timeout=60)
    _raise_for(response)
    data = response.json()
    return Submitted(str(data["request_id"]), str(data["status_url"]), str(data["response_url"]))


async def status(client: httpx.AsyncClient, status_url: str) -> str:
    """IN_QUEUE, IN_PROGRESS or COMPLETED."""
    response = await client.get(status_url, headers=_headers(), timeout=30)
    _raise_for(response)
    return str(response.json().get("status") or "")


async def result(client: httpx.AsyncClient, response_url: str) -> dict[str, Any]:
    response = await client.get(response_url, headers=_headers(), timeout=60)
    _raise_for(response)
    return response.json()


def file_url(output: dict[str, Any], field: str) -> Optional[str]:
    """The URL of an output file: {"video": {"url"}} or {"images": [{"url"}]}."""
    value = output.get(field)
    if isinstance(value, list):
        value = value[0] if value else None
    return value.get("url") if isinstance(value, dict) else None
