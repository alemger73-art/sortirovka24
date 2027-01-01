import asyncio
import importlib
import logging
import os
import pkgutil
import traceback
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path

# Load .env before other modules read os.environ (local dev + Docker with mounted .env)
try:
    from dotenv import load_dotenv

    _backend_dir = Path(__file__).resolve().parent
    for _env_path in (_backend_dir / ".env", _backend_dir.parent / ".env"):
        if _env_path.is_file():
            load_dotenv(_env_path, override=False)
except ImportError:
    pass

from core.env import is_production
from core.config import settings
from core.deploy_safety import database_target_fingerprint, environment_name, validate_runtime_safety
from core.monitoring import init_sentry
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.routing import APIRouter

# MODULE_IMPORTS_START
import models

for _, _module_name, _ in pkgutil.iter_modules(models.__path__):
    importlib.import_module(f"models.{_module_name}")

from services.database import initialize_database, close_database, check_database_health
from services.mock_data import initialize_mock_data
from services.auth import initialize_admin_user
from routers.admin_auth import initialize_admin_credentials
from services import indexnow
from services.bucket_init import initialize_buckets
# MODULE_IMPORTS_END


def setup_logging():
    """Configure the logging system."""
    if os.environ.get("IS_LAMBDA") == "true":
        return

    # Create the logs directory
    log_dir = "logs"
    if not os.path.exists(log_dir):
        os.makedirs(log_dir)

    # Generate log filename with timestamp
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    log_file = f"{log_dir}/app_{timestamp}.log"

    # Configure log format
    runtime_env = environment_name()
    build_id = os.environ.get("APP_BUILD_ID", "local")[:16]
    log_format = f"%(asctime)s - env={runtime_env} build={build_id} - %(name)s - %(levelname)s - %(message)s"

    # Root log level: DEBUG only when explicitly enabled, otherwise INFO.
    # A forced DEBUG level makes chatty libraries (aiosqlite/sqlalchemy) emit
    # thousands of lines on startup, which trips the platform's log rate limit
    # (Railway drops messages above 500 logs/sec) and slows the container down.
    root_level = logging.DEBUG if settings.debug else logging.INFO

    handlers = [logging.StreamHandler()]
    # Only write a file log locally; on managed platforms the filesystem is
    # ephemeral and the file handler just adds overhead.
    if not os.environ.get("PORT"):
        handlers.insert(0, logging.FileHandler(log_file, encoding="utf-8"))

    logging.basicConfig(level=root_level, format=log_format, handlers=handlers)

    logging.getLogger("uvicorn").setLevel(logging.INFO)
    logging.getLogger("fastapi").setLevel(logging.INFO)

    # Silence very chatty third-party loggers regardless of root level.
    for noisy in ("aiosqlite", "sqlalchemy.engine", "asyncio", "httpx", "httpcore"):
        logging.getLogger(noisy).setLevel(logging.WARNING)

    logger = logging.getLogger(__name__)
    logger.info("=== Logging system initialized ===")
    logger.info(f"Log level: {logging.getLevelName(root_level)}")
    logger.info(f"Timestamp: {timestamp}")


async def _run_startup_initialization():
    """Initialize database, seed data and external services.

    Runs as a background task so that a slow/unreachable database cannot block
    the server from accepting requests (which would make platform health checks
    time out). The app supports lazy DB initialization on first request, so the
    API still works even if this finishes after the server starts serving.
    """
    logger = logging.getLogger(__name__)

    if is_production():
        jwt_secret = os.getenv("JWT_SECRET_KEY", "").strip() or os.getenv("SECRET_KEY", "").strip()
        if not jwt_secret:
            logger.critical(
                "Production startup: JWT_SECRET_KEY (or SECRET_KEY) is not set — "
                "admin tokens may reset on redeploy. Set JWT_SECRET_KEY in Railway."
            )
        if os.getenv("DEBUG", "").strip().lower() in ("1", "true", "yes", "on"):
            logger.critical("Production startup: DEBUG=1 exposes SMS codes and verbose logs.")
        if os.getenv("SMS_EXPOSE_CODE", "").strip().lower() in ("1", "true", "yes", "on"):
            logger.critical("Production startup: SMS_EXPOSE_CODE=1 must not be enabled in production.")

    # MODULE_STARTUP_START
    db_ready = False
    try:
        await initialize_database()
        db_ready = True
    except Exception as e:
        logger.error(f"Database initialization failed: {e}")
        logger.warning("Application will start without database - lazy init on first request")

    if db_ready:
        try:
            from services.partner_profiles_seed import seed_partner_profiles
            from core.database import db_manager
            async with db_manager.async_session_maker() as session:
                await seed_partner_profiles(session)
        except Exception as e:
            logger.warning(f"Partner profiles seed skipped: {e}")
        try:
            from services.partner_shop_seed import seed_partner_shops
            from core.database import db_manager
            async with db_manager.async_session_maker() as session:
                await seed_partner_shops(session)
        except Exception as e:
            logger.warning(f"Partner shops seed skipped: {e}")

        if not is_production() and "MGX_IGNORE_INIT_DATA" not in os.environ:
            try:
                await initialize_mock_data()
            except Exception as e:
                logger.warning(f"Mock data initialization failed: {e}")
        elif is_production():
            logger.info("Production mode: skipping mock JSON seed (set MGX_IGNORE_INIT_DATA to suppress this log in dev)")

        try:
            from services.dam_alem_catalog_seed import ensure_dam_alem_catalog

            await ensure_dam_alem_catalog()
        except Exception as e:
            logger.warning(f"DAM ALEM catalog seed skipped: {e}")

        try:
            from services.dam_alem_marketing_seed import ensure_dam_alem_marketing

            await ensure_dam_alem_marketing()
        except Exception as e:
            logger.warning(f"DAM ALEM marketing seed skipped: {e}")

        try:
            await initialize_admin_user()
        except Exception as e:
            logger.warning(f"Admin user initialization failed: {e}")

        try:
            await initialize_admin_credentials()
        except Exception as e:
            logger.warning(f"Admin credentials initialization failed: {e}")

        try:
            from routers.partner_auth import initialize_all_partner_credentials

            await initialize_all_partner_credentials()
        except Exception as e:
            logger.warning(f"Partner credentials initialization failed: {e}")

        try:
            await initialize_buckets()
        except Exception as e:
            logger.warning(f"Bucket initialization failed: {e}")

    else:
        logger.warning("Skipping post-DB initialization steps (mock data, admin, buckets)")
    # MODULE_STARTUP_END

    logger.info("=== Background startup initialization completed ===")


async def _run_dispatch_loop() -> None:
    """Taxi + logistics dispatch maintenance."""
    logger = logging.getLogger(__name__)
    from core.database import db_manager
    from services.logistics_dispatch import run_logistics_maintenance
    from services.taxi_dispatch import run_dispatch_maintenance

    await asyncio.sleep(8)
    while True:
        try:
            if db_manager.async_session_maker:
                async with db_manager.async_session_maker() as session:
                    await run_dispatch_maintenance(session)
                    await run_logistics_maintenance(session)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("Dispatch loop error: %s", exc)
        await asyncio.sleep(5)


async def _run_news_agent() -> None:
    """News agent: Karaganda news → Telegram approval → site (off unless NEWS_AGENT_ENABLED)."""
    logger = logging.getLogger(__name__)
    from core.database import db_manager
    from services.news_agent import run_forever

    while not (db_manager._initialized and db_manager.async_session_maker):
        await asyncio.sleep(5)
    try:
        await run_forever(db_manager.async_session_maker)
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logger.warning("News agent stopped: %s", exc)


async def _run_site_report() -> None:
    """Daily visit report to the owner's Telegram + cleanup of old analytics events."""
    from core.database import db_manager
    from services.site_analytics import run_forever

    while not (db_manager._initialized and db_manager.async_session_maker):
        await asyncio.sleep(5)
    try:
        await run_forever(db_manager.async_session_maker)
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logging.getLogger(__name__).warning("Site report stopped: %s", exc)


async def _run_paid_services() -> None:
    """Daily payment reminders for the paid services the site depends on."""
    from core.database import db_manager
    from services.paid_services import run_forever

    while not (db_manager._initialized and db_manager.async_session_maker):
        await asyncio.sleep(5)
    try:
        await run_forever(db_manager.async_session_maker)
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logging.getLogger(__name__).warning("Paid services reminders stopped: %s", exc)


async def _run_ad_expiry() -> None:
    """Remind authors a few days before their ads end."""
    from core.database import db_manager
    from services.ad_expiry import run_forever

    while not (db_manager._initialized and db_manager.async_session_maker):
        await asyncio.sleep(5)
    try:
        await run_forever(db_manager.async_session_maker)
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logging.getLogger(__name__).warning("Ad expiry reminders stopped: %s", exc)


async def _run_shop_followups() -> None:
    """Shop WhatsApp bots ask a quiet customer once whether he chose."""
    from core.database import db_manager
    from services.shop_wa_bot import run_followups_forever

    while not (db_manager._initialized and db_manager.async_session_maker):
        await asyncio.sleep(5)
    try:
        await run_followups_forever()
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logging.getLogger(__name__).warning("Shop followups stopped: %s", exc)


async def _run_banya() -> None:
    """Баня: unpaid holds lapse, the evening report goes to the owner."""
    from core.database import db_manager
    from services.banya import run_forever

    while not (db_manager._initialized and db_manager.async_session_maker):
        await asyncio.sleep(5)
    try:
        await run_forever(db_manager.async_session_maker)
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logging.getLogger(__name__).warning("Banya loop stopped: %s", exc)


async def _run_ai_studio() -> None:
    """ИИ-студия: generations at fal.ai move forward in the background."""
    from core.database import db_manager
    from services.ai_studio import run_forever

    while not (db_manager._initialized and db_manager.async_session_maker):
        await asyncio.sleep(5)
    try:
        await run_forever(db_manager.async_session_maker)
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logging.getLogger(__name__).warning("AI studio stopped: %s", exc)


async def _run_pos_menu_sync() -> None:
    """ДАМ АЛЕМ dishes and prices follow the cashier (Касса Dam Alem)."""
    from core.database import db_manager
    from services.pos_menu_sync import run_forever

    while not (db_manager._initialized and db_manager.async_session_maker):
        await asyncio.sleep(5)
    try:
        await run_forever(db_manager.async_session_maker)
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logging.getLogger(__name__).warning("Menu from the cashier stopped: %s", exc)


async def _run_local_addresses() -> None:
    """Sortirovka streets and houses for the delivery price, kept on our side (OpenStreetMap, monthly)."""
    from core.database import db_manager
    from services.local_geocoder import run_forever

    while not (db_manager._initialized and db_manager.async_session_maker):
        await asyncio.sleep(5)
    try:
        await run_forever(db_manager.async_session_maker)
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logging.getLogger(__name__).warning("Local addresses stopped: %s", exc)


async def _run_admin_summary_watch() -> None:
    """Broadcast admin dashboard updates to WebSocket clients."""
    logger = logging.getLogger(__name__)
    from services.admin_event_hub import admin_event_hub

    await asyncio.sleep(3)
    try:
        await admin_event_hub.run_watch_loop()
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logger.warning("Admin summary watch loop stopped: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger = logging.getLogger(__name__)
    logger.info("=== Application startup initiated ===")

    # Staging fails closed when it points at an unexpected database or when
    # real outbound integrations are enabled. Production behaviour is unchanged.
    validate_runtime_safety()

    # Start heavy initialization in the background so the server begins serving
    # immediately. This ensures health checks (e.g. on /health) succeed even when
    # the database is doing a cold start, is slow, or is temporarily unreachable.
    from services.food_operations import notification_worker
    app.state._food_notifications_task = asyncio.create_task(notification_worker())
    app.state._startup_task = asyncio.create_task(_run_startup_initialization())
    app.state._taxi_dispatch_task = asyncio.create_task(_run_dispatch_loop())
    app.state._admin_summary_task = asyncio.create_task(_run_admin_summary_watch())
    app.state._news_agent_task = asyncio.create_task(_run_news_agent())
    app.state._site_report_task = asyncio.create_task(_run_site_report())
    app.state._paid_services_task = asyncio.create_task(_run_paid_services())
    app.state._ad_expiry_task = asyncio.create_task(_run_ad_expiry())
    app.state._pos_menu_task = asyncio.create_task(_run_pos_menu_sync())
    app.state._local_addresses_task = asyncio.create_task(_run_local_addresses())
    app.state._shop_followups_task = asyncio.create_task(_run_shop_followups())
    app.state._ai_studio_task = asyncio.create_task(_run_ai_studio())
    app.state._banya_task = asyncio.create_task(_run_banya())

    logger.info("=== Application startup completed (initialization running in background) ===")
    yield

    for name in ("_news_agent_task", "_site_report_task", "_paid_services_task", "_ad_expiry_task", "_pos_menu_task", "_local_addresses_task", "_shop_followups_task", "_ai_studio_task", "_banya_task"):
        task = getattr(app.state, name, None)
        if task:
            task.cancel()
    food_task = getattr(app.state, "_food_notifications_task", None)
    if food_task:
        food_task.cancel()
        try:
            await food_task
        except asyncio.CancelledError:
            pass
    # MODULE_SHUTDOWN_START
    dispatch_task = getattr(app.state, "_taxi_dispatch_task", None)
    if dispatch_task is not None and not dispatch_task.done():
        dispatch_task.cancel()
        try:
            await dispatch_task
        except (asyncio.CancelledError, Exception):
            pass
    admin_summary_task = getattr(app.state, "_admin_summary_task", None)
    if admin_summary_task is not None and not admin_summary_task.done():
        admin_summary_task.cancel()
        try:
            await admin_summary_task
        except (asyncio.CancelledError, Exception):
            pass
    startup_task = getattr(app.state, "_startup_task", None)
    if startup_task is not None and not startup_task.done():
        startup_task.cancel()
        try:
            await startup_task
        except (asyncio.CancelledError, Exception):
            pass
    await close_database()
    # MODULE_SHUTDOWN_END


_production = is_production()

app = FastAPI(
    title="Sortirovka24 API",
    description="Backend API for Sortirovka24 super-app",
    version="2.1.0",
    lifespan=lifespan,
    docs_url=None if _production else "/docs",
    redoc_url=None if _production else "/redoc",
    openapi_url=None if _production else "/openapi.json",
)


# MODULE_MIDDLEWARE_START
# CORS: the SPA is served from the same origin as the API, so cross-origin
# requests are not normally needed. We still allow localhost (dev) and the
# Railway domain, and any extra origins listed in CORS_ALLOWED_ORIGINS
# (comma-separated) — e.g. a custom domain.
_cors_env = os.getenv("CORS_ALLOWED_ORIGINS", "").strip()
if _cors_env:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(dict.fromkeys(["https://localhost", "capacitor://localhost"] + [o.strip() for o in _cors_env.split(",") if o.strip()])),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["*"],
    )
else:
    app.add_middleware(
        CORSMiddleware,
        # Only our own sites: any *.up.railway.app app could otherwise call the API from a browser.
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$|^https://(www\.)?sortirovka24\.kz$|^https://sortirovka24[a-z0-9-]*\.up\.railway\.app$|^capacitor://localhost$|^ionic://localhost$|^https://localhost$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["*"],
    )

# SDK compatibility: unwrap { "data": { ... } } envelope from @metagptx/web-sdk
from middleware.sdk_compat import SDKCompatMiddleware
app.add_middleware(SDKCompatMiddleware)

# Protect admin-managed entity writes (edit/delete) from unauthenticated access.
# Public submission forms (announcements, complaints, orders, …) stay open.
# Disable instantly via ENTITY_WRITE_PROTECTION=off if ever needed.
from middleware.entity_guard import EntityWriteGuardMiddleware
app.add_middleware(EntityWriteGuardMiddleware)

# Browser hardening headers on every response (HSTS, no MIME sniffing, no framing).
from middleware.security_headers import SecurityHeadersMiddleware
app.add_middleware(SecurityHeadersMiddleware)

# Outermost: resolve the real visitor IP (Cloudflare -> Railway) before any per-IP limit.
from core.client_ip import RealClientIPMiddleware
app.add_middleware(RealClientIPMiddleware)

@app.middleware('http')
async def canonical_pwa_origin(request: Request, call_next):
    from core.pwa_origin import canonical_web_redirect
    target = canonical_web_redirect(request)
    if target:
        return RedirectResponse(target, status_code=301)
    return await call_next(request)
# MODULE_MIDDLEWARE_END


# Auto-discover and include all routers from the local `routers` package
def include_routers_from_package(app: FastAPI, package_name: str = "routers") -> None:
    """Discover and include all APIRouter objects from a package.

    This scans the given package (and subpackages) for module-level variables that
    are instances of FastAPI's APIRouter. It supports "router", "admin_router" names.
    """

    logger = logging.getLogger(__name__)

    try:
        pkg = importlib.import_module(package_name)
    except Exception as exc:  # pragma: no cover - defensive logging
        logger.debug("Routers package '%s' not loaded: %s", package_name, exc)
        return

    discovered: int = 0
    for _finder, module_name, is_pkg in pkgutil.walk_packages(pkg.__path__, pkg.__name__ + "."):
        # Only import leaf modules; subpackages will be walked automatically
        if is_pkg or module_name.rsplit(".", 1)[-1].startswith("frontpad"):
            continue
        try:
            module = importlib.import_module(module_name)
        except Exception as exc:  # pragma: no cover - defensive logging
            logger.warning("Failed to import module '%s': %s", module_name, exc)
            continue

        # Check for router variable names: router and admin_router
        for attr_name in ("router", "admin_router"):
            if not hasattr(module, attr_name):
                continue

            attr = getattr(module, attr_name)

            if isinstance(attr, APIRouter):
                app.include_router(attr)
                discovered += 1
                logger.info("Included router: %s.%s", module_name, attr_name)
            elif isinstance(attr, (list, tuple)):
                for idx, item in enumerate(attr):
                    if isinstance(item, APIRouter):
                        app.include_router(item)
                        discovered += 1
                        logger.info("Included router from list: %s.%s[%d]", module_name, attr_name, idx)

    if discovered == 0:
        logger.debug("No routers discovered in package '%s'", package_name)


# Setup logging before router discovery
setup_logging()
init_sentry()
include_routers_from_package(app, "routers")

def _collect_route_paths(routes, prefix: str = "") -> set[str]:
    paths: set[str] = set()
    for route in routes:
        path = getattr(route, "path", None)
        if path:
            full = (prefix + path).replace("//", "/")
            paths.add(full)
        nested = getattr(route, "routes", None)
        if nested:
            child_prefix = prefix + (path or "")
            paths.update(_collect_route_paths(nested, child_prefix))
    return paths


# Fail fast: auth/account endpoints must be registered in production startup.
required_paths = {
    "/api/v1/account-deletion/me",
    "/api/v1/account-deletion/admin",
    "/api/v1/account/register/request-sms",
    "/api/v1/account/register/confirm",
    "/api/v1/account/login",
}
registered_paths = set(app.openapi().get("paths", {}).keys()) or _collect_route_paths(app.routes)
missing_paths = sorted(required_paths - registered_paths)
if missing_paths:
    raise RuntimeError(f"Critical account routes are missing: {missing_paths}")


_server_error_tasks: set = set()


def _watch_server_error(request: Request, message: str, stack: str) -> None:
    """Error watch: remember the server error and alert the owner once (never breaks the response)."""
    async def save() -> None:
        try:
            from core.database import db_manager
            from services import site_analytics as sa
            if not db_manager.async_session_maker:
                return
            async with db_manager.async_session_maker() as db:
                row, new = await sa.record_error(db, source="server", message=message, stack=stack,
                                                 path=f"{request.method} {request.url.path}")
                if new or not row.notified:
                    row.notified = True
                    await db.commit()
                    await sa.alert_new_error(row)
        except Exception:
            logging.getLogger(__name__).warning("error watch failed", exc_info=True)
    try:
        task = asyncio.get_running_loop().create_task(save())
        _server_error_tasks.add(task)
        task.add_done_callback(_server_error_tasks.discard)
    except RuntimeError:
        pass


# Add exception handler for all exceptions except HTTPException
@app.exception_handler(Exception)
async def general_exception_handler(request: Request, exc: Exception):
    """Handle all exceptions except HTTPException

    - Dev environment: Return full stack trace and exception details
    - Prod environment: Return only "Internal server error"
    """
    # Re-raise HTTPException to let FastAPI handle it normally
    if isinstance(exc, HTTPException):
        raise exc

    logger = logging.getLogger(__name__)
    error_message = str(exc)
    error_type = type(exc).__name__

    # Log full error details regardless of environment
    logger.error(f"Exception: {error_type}: {error_message}\n{traceback.format_exc()}")
    _watch_server_error(request, f"{error_type}: {error_message}", traceback.format_exc())

    # Determine if we're in dev environment
    is_dev = not is_production()

    if is_dev:
        # Dev environment: return full stack trace and exception details
        error_detail = f"{error_type}: {error_message}\n{traceback.format_exc()}"
        return JSONResponse(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, content={"detail": error_detail})
    else:
        # Prod environment: return only generic error message
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, content={"detail": "Internal Server Error"}
        )


# ─── Frontend (SPA) serving ──────────────────────────────────────────────
# In production the built React app is copied next to the backend (frontend_dist)
# and served from the SAME origin as the API. This matches the frontend's
# config (relative /api/... calls) and means a single Railway URL serves the
# whole site — no separate frontend host or CORS needed.
FRONTEND_DIR = Path(__file__).resolve().parent / "frontend_dist"
_FRONTEND_INDEX = FRONTEND_DIR / "index.html"
_RESERVED_PREFIXES = ("api", "health", "docs", "redoc", "openapi.json")
# Pages are always re-checked: an old copy would ask for page parts that the last release removed.
HTML_CACHE = "no-cache"


@app.get("/")
async def root():
    if _FRONTEND_INDEX.is_file():
        from services.seo_renderer import build_seo_page, render_html

        page = await build_seo_page("/")
        document = _FRONTEND_INDEX.read_text(encoding="utf-8")
        return HTMLResponse(
            render_html(document, page),
            headers={"Cache-Control": HTML_CACHE},
        )
    return {"message": "FastAPI Modular Template is running"}


@app.get("/health")
async def health_check():
    db_ok = await check_database_health()
    return {
        "status": "healthy" if db_ok else "degraded",
        "version": "2.1.0",
        "frontend_build": os.environ.get("APP_BUILD_ID", "unknown"),
        "environment": environment_name(),
        "database_target": database_target_fingerprint(),
        "database": "ok" if db_ok else "unavailable",
    }


@app.get("/health/live")
async def liveness_check():
    return {
        "status": "alive",
        "version": "2.1.0",
        "frontend_build": os.environ.get("APP_BUILD_ID", "unknown"),
        "environment": environment_name(),
    }


@app.get("/health/ready")
async def readiness_check():
    db_ok = await check_database_health()
    payload = {
        "status": "ready" if db_ok else "not_ready",
        "version": "2.1.0",
        "frontend_build": os.environ.get("APP_BUILD_ID", "unknown"),
        "environment": environment_name(),
        "database_target": database_target_fingerprint(),
        "database": "ok" if db_ok else "unavailable",
    }
    return JSONResponse(payload, status_code=200 if db_ok else 503)


if FRONTEND_DIR.is_dir():
    @app.get("/sitemap.xml", include_in_schema=False)
    async def sitemap_xml():
        from services.seo_renderer import build_sitemap_xml

        return HTMLResponse(
            await build_sitemap_xml(),
            media_type="application/xml",
            headers={"Cache-Control": "public, max-age=900, stale-while-revalidate=3600"},
        )

    @app.get("/rss.xml", include_in_schema=False)
    async def news_rss():
        from services.seo_local import build_rss

        return Response(await build_rss(), media_type="application/rss+xml", headers={"Cache-Control": "public, max-age=900"})

    @app.get(f"/{indexnow.KEY}.txt", include_in_schema=False)
    async def indexnow_key():
        """Search engines read it to make sure that the notices about new pages come from this site."""
        return Response(indexnow.KEY, media_type="text/plain")

    @app.get("/ads", include_in_schema=False)
    async def redirect_ads():
        return RedirectResponse("/announcements", status_code=301)

    @app.get("/pharmacy", include_in_schema=False)
    async def redirect_pharmacy():
        return RedirectResponse("/apteka", status_code=301)

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        """Serve static assets and fall back to index.html for client-side routes."""
        # Never shadow the API, docs or health endpoints.
        if full_path.split("/", 1)[0] in _RESERVED_PREFIXES:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
        if full_path.endswith("/"):
            return RedirectResponse("/" + full_path.rstrip("/"), status_code=301)
        if full_path in {"dashboard", "panel", "wp-admin"} or full_path.startswith(("dashboard/", "panel/", "wp-admin/")):
            return RedirectResponse("/", status_code=301)
        candidate = (FRONTEND_DIR / full_path).resolve()
        # Guard against path traversal, then serve the real file if it exists.
        if FRONTEND_DIR in candidate.parents and candidate.is_file():
            headers = {}
            if full_path.startswith("assets/"):
                # File names carry a content hash: a new release gets new names, so cache forever.
                headers["Cache-Control"] = "public, max-age=31536000, immutable"
            elif candidate.suffix in {".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico", ".woff2", ".mp3"}:
                headers["Cache-Control"] = "public, max-age=86400"
            if candidate.name in {"index.html", "sw.js", "push-sw.js", "manifest.json", "operator.webmanifest", "offline.html"} or full_path == "":
                headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
                headers["CDN-Cache-Control"] = "no-store"
                headers["Cloudflare-CDN-Cache-Control"] = "no-store"
            if candidate.name == "manifest.json":
                from services import app_manifest

                return Response(await app_manifest.current(candidate.read_text(encoding="utf-8")), headers=headers, media_type="application/manifest+json")
            return FileResponse(candidate, headers=headers if headers else None,
                media_type='application/manifest+json' if candidate.name == 'operator.webmanifest' else None)
        # Public routes receive server-rendered metadata and meaningful HTML.
        # React replaces the prerendered shell after it starts.
        from services.seo_renderer import build_seo_page, render_html

        page = await build_seo_page("/" + full_path)
        document = _FRONTEND_INDEX.read_text(encoding="utf-8")
        return HTMLResponse(
            render_html(document, page),
            status_code=page.status_code,
            headers={"Cache-Control": HTML_CACHE},
        )


def run_in_debug_mode(app: FastAPI):
    """Run the FastAPI app in debug mode with proper asyncio handling.

    This function handles the special case of running in a debugger (PyCharm, VS Code, etc.)
    where asyncio is patched, causing conflicts with uvicorn's asyncio_run.

    It loads environment variables from ../.env and uses asyncio.run() directly
    to avoid uvicorn's asyncio_run conflicts.

    Args:
        app: The FastAPI application instance
    """
    import asyncio
    from pathlib import Path

    import uvicorn
    from dotenv import load_dotenv

    # Load environment variables from ../.env in debug mode
    # If `LOCAL_DEBUG=true` is set, then MetaGPT's `ProjectBuilder.build()` will generate the `.env` file
    env_path = Path(__file__).parent.parent / ".env"
    if env_path.exists():
        load_dotenv(env_path, override=True)
        logger = logging.getLogger(__name__)
        logger.info(f"Loaded environment variables from {env_path}")

    # In debug mode, use asyncio.run() directly to avoid uvicorn's asyncio_run conflicts
    config = uvicorn.Config(
        app,
        host="0.0.0.0",
        port=int(settings.port),
        log_level="info",
    )
    server = uvicorn.Server(config)
    asyncio.run(server.serve())


if __name__ == "__main__":
    import sys

    import uvicorn

    # Detect if running in debugger (PyCharm, VS Code, etc.)
    # Debuggers patch asyncio which conflicts with uvicorn's asyncio_run
    is_debugging = "pydevd" in sys.modules or (hasattr(sys, "gettrace") and sys.gettrace() is not None)

    if is_debugging:
        run_in_debug_mode(app)
    else:
        # Enable reload in normal mode
        uvicorn.run(
            app,
            host="0.0.0.0",
            port=int(settings.port),
            reload_excludes=["**/*.py"],
        )
