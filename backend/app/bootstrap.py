"""Runs every time the API container starts (see docker-entrypoint.sh). Safe to run again and again.

1. Creates any missing database tables (and the OJASS ID counter).
2. Creates the first SUPERADMIN from ADMIN_USERNAME / ADMIN_PASSWORD, but only while no staff account exists.
"""
import asyncio
import logging

from sqlalchemy import select

from app import models  # noqa: F401  (registers the tables)
from app.config import settings
from app.db import Base, SessionLocal, engine
from app.models import Staff, StaffRole
from app.security import hash_password

log = logging.getLogger("bootstrap")


async def create_tables() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    log.info("database tables are ready")


async def create_first_admin() -> None:
    username = settings.admin_username.strip().lower()
    async with SessionLocal() as db:
        if await db.scalar(select(Staff.id).limit(1)):
            return
        if not (username and settings.admin_password):
            log.warning("no staff account exists yet. Set ADMIN_USERNAME and ADMIN_PASSWORD in .env, "
                        "or run: docker compose exec api python -m app.create_staff")
            return
        db.add(Staff(username=username, role=StaffRole.SUPERADMIN,
                     password_hash=await hash_password(settings.admin_password)))
        await db.commit()
    log.info("created the first SUPERADMIN '%s'", username)


async def main() -> None:
    await create_tables()
    await create_first_admin()
    await engine.dispose()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    asyncio.run(main())
