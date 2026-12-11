import logging
from app.config import settings
from app.db import get_session

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from sqlalchemy import text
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

