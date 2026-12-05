"""Settling payments. THE ONLY PLACE that marks a payment successful or creates an OJASS ID."""
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import exists, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import audit
from app.config import settings
from app.models import Candidate, Payment, PaymentStatus

log = logging.getLogger("payments")


@dataclass
class SettleResult:
    status: str  # settled | already_settled | unknown_order | amount_mismatch | duplicate_payment
    email: str | None = None
    name: str | None = None
    ojass_id: str | None = None


async def settle_payment(
    db: AsyncSession, *, order_id: str, gateway_payment_id: str,
    amount: int, currency: str, raw: dict | None = None,
) -> SettleResult:
    """Idempotent: safe to call any number of times, from webhooks or reconciliation.

    Row locks (SELECT ... FOR UPDATE) make concurrent calls for the same order or candidate
    run one after another, so a candidate can never get two OJASS IDs.
    """
    payment = await db.scalar(
        select(Payment).where(Payment.gateway_order_id == order_id).with_for_update()
    )
    if payment is None:
        log.warning("webhook for unknown order %s", order_id)
        return SettleResult("unknown_order")
    if payment.status in (PaymentStatus.SUCCESS, PaymentStatus.REFUNDED):
        return SettleResult("already_settled")

    if amount != payment.amount or currency != payment.currency:
        payment.failure_reason = f"amount_mismatch: gateway sent {amount} {currency}"
        audit(db, action="payment.amount_mismatch", entity="payment", entity_id=payment.id,
              after={"expected": payment.amount, "got": amount, "currency": currency,
                     "gateway_payment_id": gateway_payment_id})
        await db.commit()
        log.error("amount mismatch on order %s", order_id)
        return SettleResult("amount_mismatch")

    candidate = await db.scalar(
        select(Candidate).where(Candidate.id == payment.candidate_id).with_for_update()
    )
    already_paid = await db.scalar(
        select(exists().where(
            Payment.candidate_id == payment.candidate_id,
            Payment.status == PaymentStatus.SUCCESS,
            Payment.id != payment.id,
        ))
    )
    if already_paid:
        # The candidate paid twice (two orders). Keep the first, flag this one for a manual refund.
        payment.failure_reason = "duplicate_payment_needs_refund"
        payment.gateway_payment_id = gateway_payment_id
        audit(db, action="payment.duplicate", entity="payment", entity_id=payment.id,
              after={"gateway_payment_id": gateway_payment_id})
        await db.commit()
        log.error("duplicate payment on order %s needs refund", order_id)
        return SettleResult("duplicate_payment")

    payment.status = PaymentStatus.SUCCESS
    payment.gateway_payment_id = gateway_payment_id
    payment.failure_reason = None
    if raw is not None:
        payment.raw_webhook = raw
    if candidate.ojass_id is None:
        seq = await db.scalar(text("SELECT nextval('ojass_id_seq')"))
        candidate.ojass_id = f"OJASS{settings.fest_year % 100:02d}{seq:05d}"
    audit(db, action="payment.settled", entity="payment", entity_id=payment.id,
          after={"candidate_id": candidate.id, "ojass_id": candidate.ojass_id,
                 "gateway_payment_id": gateway_payment_id})
    await db.commit()
    return SettleResult("settled", candidate.email, candidate.name, candidate.ojass_id)

## TODO CREATE QR TICKET
def receipt_email(name: str, ojass_id: str) -> tuple[str, str]:
    subject = f"Payment received: your OJASS ID is {ojass_id}"
    body = (
        f"Hi {name},\n\nWe received your payment. Your OJASS ID is {ojass_id}.\n"
        "Keep it handy: you will need it at the venue.\n\nSee you at OJASS!\n"
    )
    return subject, body


async def reconcile_pending(db: AsyncSession, gateway, *, min_age_minutes: int = 5,
                            abandon_after_hours: int = 48, limit: int = 100) -> list[SettleResult]:
    """Safety net for missed webhooks: ask the gateway about old PENDING payments."""
    now = datetime.now(timezone.utc)
    pending = (await db.scalars(
        select(Payment)
        .where(Payment.status == PaymentStatus.PENDING,
               Payment.created_at < now - timedelta(minutes=min_age_minutes))
        .order_by(Payment.created_at).limit(limit)
    )).all()
    results: list[SettleResult] = []
    for p in pending:
        order_id, created_at = p.gateway_order_id, p.created_at
        try:
            items = await gateway.order_payments(order_id)
        except Exception:
            log.exception("could not check order %s", order_id)
            continue
        captured = next((i for i in items if i.get("status") == "captured"), None)
        if captured:
            results.append(await settle_payment(
                db, order_id=order_id, gateway_payment_id=captured["id"],
                amount=captured["amount"], currency=captured["currency"], raw=captured,
            ))
        elif created_at < now - timedelta(hours=abandon_after_hours):
            p.status = PaymentStatus.FAILED
            p.failure_reason = "abandoned"
            audit(db, action="payment.abandoned", entity="payment", entity_id=p.id)
            await db.commit()
    return results
