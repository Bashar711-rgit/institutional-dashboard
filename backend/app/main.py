"""FastAPI application entry point (Application / API layer)."""
from __future__ import annotations

import logging
import threading
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .config import settings
from .routers import admin, alerts, analysis, auth, datasets, kpis, orgs, reports, users

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("idash")

app = FastAPI(
    title="Institutional Dashboard API",
    description="لوحة تحكم تفاعلية عامة لتحليل بيانات المؤسسات ودعم اتخاذ القرار — REST API",
    version=admin.VERSION,
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=settings.cors_origin_regex,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Org-Id"],
    expose_headers=["Content-Disposition"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Response-Time-ms"] = f"{1000 * (time.perf_counter() - start):.1f}"
    return response


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    log.exception("unhandled error on %s", request.url.path)
    return JSONResponse(status_code=500, content={"detail": "internal_error"})


for r in (auth.router, users.router, orgs.router, admin.router, datasets.router, kpis.router,
          analysis.router, reports.router, alerts.router):
    app.include_router(r)

_booted = False
_boot_lock = threading.Lock()


def ensure_booted() -> None:
    """Create schema + demo seed once per process (works with or without ASGI lifespan, e.g. serverless)."""
    global _booted
    if _booted:
        return
    with _boot_lock:
        if _booted:
            return
        from .seed import bootstrap

        bootstrap()
        _booted = True


@app.on_event("startup")
def _startup() -> None:
    ensure_booted()


@app.middleware("http")
async def boot_guard(request: Request, call_next):
    if not _booted:
        await run_in_threadpool(ensure_booted)
    return await call_next(request)


@app.get("/api/health", tags=["system"])
def health():
    from sqlalchemy import text

    from .database import engine

    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"status": "ok", "database": engine.dialect.name, "version": admin.VERSION}
