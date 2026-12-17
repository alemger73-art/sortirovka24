"""Partner shops' WhatsApp: the secret QR page to link the shop's number, and WAHA's webhook."""

from __future__ import annotations

import asyncio
import logging

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response

from services import shop_wa, shop_wa_bot

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/shop-wa", tags=["shop-wa"])
_tasks: set[asyncio.Task] = set()
_locks: dict[str, asyncio.Lock] = {}
NO_STORE = {"Cache-Control": "no-store", "X-Robots-Tag": "noindex"}

PAGE = """<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Подключение WhatsApp</title>
<style>
body{margin:0;font:17px/1.45 system-ui,sans-serif;background:#f4f6f8;color:#14202b;display:flex;justify-content:center}
main{max-width:420px;padding:24px 16px;text-align:center}
h1{font-size:22px;margin:0 0 6px}
#qr{width:280px;height:280px;margin:18px auto;background:#fff;border-radius:16px;padding:12px;box-shadow:0 2px 12px #0001}
#qr img{width:100%;height:100%;image-rendering:pixelated}
#msg{font-weight:600;min-height:1.5em}
ol{text-align:left;padding-left:22px;color:#33424f}
.ok{color:#128c3e;font-size:24px}
</style></head><body><main>
<h1>WhatsApp «__NAME__»</h1>
<div>Отсканируйте код <b>телефоном магазина</b></div>
<div id="qr"></div><div id="msg">Загружаю код…</div>
<ol><li>На телефоне магазина откройте WhatsApp</li>
<li>⋮ или «Настройки» → «Связанные устройства» → «Привязать устройство»</li>
<li>Наведите камеру на этот код. Он обновляется сам</li></ol>
<script>
const base = location.pathname;
async function tick(){
  let s = "OFFLINE";
  try { s = (await (await fetch(base + "/status", {cache:"no-store"})).json()).status; } catch(e) {}
  const qr = document.getElementById("qr"), msg = document.getElementById("msg");
  if (s === "WORKING") { qr.innerHTML = ""; qr.style.display = "none";
    msg.innerHTML = '<span class="ok">Подключено ✅</span><br>Можно закрыть страницу'; return; }
  if (s === "SCAN_QR_CODE") { qr.style.display = ""; qr.innerHTML = '<img alt="QR-код" src="' + base + '/qr.png?t=' + Date.now() + '">';
    msg.textContent = "Код действует ~20 секунд и обновляется сам"; }
  else { qr.innerHTML = ""; msg.textContent = "Готовлю код, подождите несколько секунд…"; }
  setTimeout(tick, 8000);
}
tick();
</script></main></body></html>"""

NAMES = {"raketa": "Ракета"}


def _check(slug: str, token: str) -> None:
    if not shop_wa.link_ok(slug, token):
        raise HTTPException(404, "not found")


@router.get("/{slug}/link/{token}", response_class=HTMLResponse)
async def link_page(slug: str, token: str):
    _check(slug, token)
    return HTMLResponse(PAGE.replace("__NAME__", NAMES.get(slug, slug)), headers=NO_STORE)


@router.get("/{slug}/link/{token}/status")
async def link_status(slug: str, token: str):
    _check(slug, token)
    async with httpx.AsyncClient() as client:
        status = await shop_wa.status(client, slug)
        if status in ("FAILED", "STOPPED"):
            await shop_wa.restart(client, slug)   # the page is open: someone is ready to scan
            status = "STARTING"
        return JSONResponse({"status": status}, headers=NO_STORE)


@router.get("/{slug}/link/{token}/qr.png")
async def link_qr(slug: str, token: str):
    _check(slug, token)
    async with httpx.AsyncClient() as client:
        if await shop_wa.status(client, slug) != "SCAN_QR_CODE":
            raise HTTPException(409, "no qr now")
        png = await shop_wa.qr_png(client, slug)
    if png is None:
        raise HTTPException(503, "qr not ready")
    return Response(png, media_type="image/png", headers=NO_STORE)


async def _process(slug: str, event: dict) -> None:
    p = event.get("payload") or {}
    chat = str((p.get("to") if p.get("fromMe") else p.get("from")) or "")
    if p.get("fromMe"):
        await _run(slug, event)   # the shop's own message is noted at once, never queued behind a bot answer
        return
    async with _locks.setdefault(f"{slug}:{chat}", asyncio.Lock()):   # one customer message at a time per chat
        await _run(slug, event)


async def _run(slug: str, event: dict) -> None:
    try:
        async with httpx.AsyncClient() as client:
            outcome = await shop_wa_bot.handle_event(event, client, slug)
        if outcome.action != "ignored":
            logger.info("[ShopWA] %s: %s", slug, outcome.action)
    except Exception as exc:
        logger.warning("[ShopWA] %s event failed: %s", slug, exc)


@router.post("/{slug}/waha")
async def waha_webhook(slug: str, request: Request, key: str = Query("")):
    """Incoming messages of the shop's number; the bot answers in the background so WAHA never waits for the AI."""
    if shop_wa.gateway(slug) is None or not shop_wa.hook_ok(key):
        raise HTTPException(403, "forbidden")
    try:
        event = await request.json()
    except ValueError:
        raise HTTPException(400, "bad json")
    if isinstance(event, dict):
        task = asyncio.create_task(_process(slug, event))
        _tasks.add(task)
        task.add_done_callback(_tasks.discard)
    return {"ok": True}
