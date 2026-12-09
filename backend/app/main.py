import logging
# from app.config import production_problems, settings
from app.config import settings
from app.db import get_session

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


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

