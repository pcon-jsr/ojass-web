"""Settles payments that were paid at Razorpay but never confirmed (browser closed, webhook missed).

The `reconcile` service in docker-compose.yml runs this every 10 minutes. By hand:

    docker compose exec api python -m app.reconcile
"""
import asyncio
import logging
import sys

from app.db import SessionLocal, engine
from app.email import send_email
from app.payments.gateway import get_gateway
from app.payments.service import SettleResult, receipt_email, reconcile_pending

log = logging.getLogger("reconcile")
EVERY_SECONDS = 600


async def run_once() -> None:
    gateway = get_gateway()
    async with SessionLocal() as db:
        results: list[SettleResult] = await reconcile_pending(db, gateway)
    for r in results:
        if r.status == "settled":
            send_email(r.email, *receipt_email(r.name, r.ojass_id))
    log.info("reconciled %d payments (%d newly settled)", len(results),
             sum(r.status == "settled" for r in results))


async def main(loop: bool) -> None:
    while True:
        try:
            await run_once()
        except Exception as e:  # payments not configured yet, gateway down...: try again next time
            if not loop:
                raise
            log.warning("skipped: %s", getattr(e, "detail", e))
        if not loop:
            break
        await asyncio.sleep(EVERY_SECONDS)
    await engine.dispose()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    asyncio.run(main(loop="--loop" in sys.argv))
