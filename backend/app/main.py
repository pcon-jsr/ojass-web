import logging
from app.config import settings
from app.db import get_session

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

## roumtesss by ayusss
from app.routers import (
    accommodation, admin_accommodation, admin_auth, admin_candidates, admin_checkin, admin_events,
    admin_materials, admin_overview, admin_payments, admin_results, admin_sponsors, admin_staff,
    auth, events, me, payments, results, sponsors, teams,
)


## docker compose logs for these logs
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")

is_dev = settings.env == "dev"

app = FastAPI(
    title="OJASS API",
    docs_url="/docs" if is_dev else None,
    redoc_url=None,
    openapi_url="/openapi.json" if is_dev else None,
    swagger_ui_parameters={"persistAuthorization": True},
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.exception_handler(DBAPIError)
async def bad_database_input(request: Request, exc: DBAPIError):
    """Values PostgreSQL cannot store (NUL bytes, numbers too large) are the caller's mistake, not a crash."""
    code = getattr(exc.orig, "sqlstate", None) or ""
    if not code.startswith("22"):  # class 22 = "data exception"; anything else is a real error
        raise exc
    logging.getLogger("app").warning("rejected input on %s: %s", request.url.path, exc.orig)
    return JSONResponse(status_code=422, content={"detail": "Invalid input"})


## ADD_tulululuters <3<3 hehe

# staff-facing
for r in (admin_auth, admin_events, admin_materials, admin_checkin, admin_candidates,
          admin_payments, admin_staff, admin_overview, admin_results, admin_sponsors,
          admin_accommodation):
    app.include_router(r.router)

# candidate-facing
for r in (auth, me, events, teams, payments, results, sponsors, accommodation):
    app.include_router(r.router)


@app.get("/")
async def home():
    return "Ojass'27 Backend API - Refer to http://localhost:8000/docs for API docs."


@app.get("/health")
async def health() -> dict:
    """service ok not ok"""
    return {"status": "ok"}


@app.get("/health/ready")
async def ready(session: AsyncSession = Depends(get_session)) -> dict:
    """DB RUNNIN HUSS HUSS HUSS"""
    try:
        await session.execute(text("SELECT 1"))
    except Exception:
        raise HTTPException(status_code=503, detail="database unavailable")
    return {"status": "ok"}

