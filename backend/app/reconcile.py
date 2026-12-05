"""Run from cron every ~10 minutes:

    docker compose -f docker-compose.yml exec -T api python -m app.reconcile
"""
import asyncio
import logging

from app.db import SessionLocal, engine
from app.email import send_email
from app.payments.gateway import get_gateway
from app.payments.service import SettleResult, receipt_email, reconcile_pending

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("reconcile")


async def main() -> None:
    gateway = get_gateway()
    async with SessionLocal() as db:
        results: list[SettleResult] = await reconcile_pending(db, gateway)
    for r in results:
        if r.status == "settled":
            send_email(r.email, *receipt_email(r.name, r.ojass_id))
    log.info("reconciled %d payments (%d newly settled)", len(results),
             sum(r.status == "settled" for r in results))
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
