import json
import logging
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import ratelimit
from app.db import get_session
from app.deps import current_candidate
from app.utils.fees import fee_for
from app.email import send_email
from app.models import Candidate, Payment, PaymentStatus
from app.payments.gateway import GatewayError, RazorpayGateway, get_gateway
from app.payments.service import receipt_email, settle_payment
from app.schemas.payments import OrderOut, PaymentStatusOut, VerifyIn

log = logging.getLogger("payments")
router = APIRouter(prefix="/payments", tags=["payments"])


async def _has_success(db: AsyncSession, candidate_id: int) -> bool:
    return bool(await db.scalar(select(exists().where(
        Payment.candidate_id == candidate_id, Payment.status == PaymentStatus.SUCCESS))))


@router.post("/orders", response_model=OrderOut)
async def create_order(
    c: Candidate = Depends(current_candidate),
    db: AsyncSession = Depends(get_session),
    gateway: RazorpayGateway = Depends(get_gateway),
):
    if not c.email_verified:
        raise HTTPException(status_code=403, detail="Verify your email before paying")
    if await _has_success(db, c.id):
        raise HTTPException(status_code=409, detail="Already paid")
    if not c.avatar_file:  # activation step 1 is the profile picture, step 2 is this payment
        raise HTTPException(status_code=403, detail="Add your profile picture before paying")

    # reuse a recent unpaid order instead of creating a new one every click
    recent = await db.scalar(
        select(Payment).where(
            Payment.candidate_id == c.id, Payment.status == PaymentStatus.PENDING,
            Payment.created_at > datetime.now(timezone.utc) - timedelta(hours=1),
        ).order_by(Payment.created_at.desc()).limit(1)
    )
    if recent:
        return OrderOut(order_id=recent.gateway_order_id, amount=recent.amount,
                        currency=recent.currency, key_id=gateway.key_id)

    if await ratelimit.too_many(db, f"order:{c.id}", 10, 3600):
        raise HTTPException(status_code=429, detail="Too many attempts. Try again later.")
    await ratelimit.record(db, f"order:{c.id}")

    amount = fee_for(c)
    try:
        order_id = await gateway.create_order(
            amount=amount, currency="INR", receipt=f"c{c.id}-{int(time.time())}",
            notes={"candidate_id": str(c.id), "username": c.username},
        )
    except GatewayError:
        log.exception("could not create gateway order")
        raise HTTPException(status_code=502, detail="Payment service unavailable, try again")
    db.add(Payment(candidate_id=c.id, gateway_order_id=order_id, amount=amount, currency="INR"))
    await db.commit()
    return OrderOut(order_id=order_id, amount=amount, currency="INR", key_id=gateway.key_id)


@router.get("/status", response_model=PaymentStatusOut)
async def payment_status(c: Candidate = Depends(current_candidate), db: AsyncSession = Depends(get_session)):
    """Poll this after checkout. It only reports what the webhook has already recorded."""
    last = await db.scalar(
        select(Payment).where(Payment.candidate_id == c.id).order_by(Payment.created_at.desc()).limit(1)
    )
    return PaymentStatusOut(
        paid=await _has_success(db, c.id), ojass_id=c.ojass_id,
        last_status=last.status if last else None,
    )


@router.post("/verify", response_model=PaymentStatusOut)
async def verify_payment(
    body: VerifyIn, bg: BackgroundTasks, c: Candidate = Depends(current_candidate),
    db: AsyncSession = Depends(get_session), gateway: RazorpayGateway = Depends(get_gateway),
):
    """The site calls this right after Checkout succeeds, so the candidate sees the result at once (and it works
    where webhooks cannot reach, like localhost). Proof is the signature AND a server-side lookup at Razorpay,
    never the browser's word. Safe to repeat: settling is idempotent, the webhook may arrive too."""
    p = await db.scalar(select(Payment).where(
        Payment.gateway_order_id == body.razorpay_order_id, Payment.candidate_id == c.id))
    if p is None:
        raise HTTPException(status_code=404, detail="Order not found")
    if not gateway.verify_checkout_signature(body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature):
        raise HTTPException(status_code=400, detail="Invalid payment signature")
    if p.status != PaymentStatus.SUCCESS:
        try:
            info = await gateway.fetch_payment(body.razorpay_payment_id)
        except GatewayError:
            raise HTTPException(status_code=502, detail="Could not confirm the payment, try again")
        if info.get("order_id") != p.gateway_order_id or info.get("status") != "captured":
            raise HTTPException(status_code=409, detail="Payment is not confirmed yet")
        result = await settle_payment(db, order_id=p.gateway_order_id, gateway_payment_id=info["id"],
                                      amount=info["amount"], currency=info["currency"], raw=info)
        if result.status == "settled":
            bg.add_task(send_email, result.email, *receipt_email(result.name, result.ojass_id))
    await db.refresh(c)
    await db.refresh(p)
    return PaymentStatusOut(paid=await _has_success(db, c.id), ojass_id=c.ojass_id, last_status=p.status)


@router.post("/webhook")
async def webhook(
    request: Request, bg: BackgroundTasks,
    db: AsyncSession = Depends(get_session),
    gateway: RazorpayGateway = Depends(get_gateway),
):
    """Called by Razorpay, server to server. The ONLY trusted source of payment success."""
    body = await request.body()  # raw bytes: the signature is computed over exactly these
    if not gateway.verify_webhook(body, request.headers.get("x-razorpay-signature", "")):
        raise HTTPException(status_code=400, detail="Invalid signature")
    try:
        event = json.loads(body)
        name = event["event"]
        entity = event["payload"]["payment"]["entity"]
    except (ValueError, KeyError, TypeError):
        return {"status": "ignored"}  # signed but not an event we use; do not make Razorpay retry

    if name in ("payment.captured", "order.paid") and entity.get("status") == "captured":
        result = await settle_payment(
            db, order_id=entity["order_id"], gateway_payment_id=entity["id"],
            amount=entity["amount"], currency=entity["currency"], raw=event,
        )
        if result.status == "settled":
            bg.add_task(send_email, result.email, *receipt_email(result.name, result.ojass_id))
        return {"status": result.status}

    if name == "payment.failed":
        # the candidate may retry on the same order, so keep it PENDING and just note the reason
        payment = await db.scalar(
            select(Payment).where(Payment.gateway_order_id == entity.get("order_id")).with_for_update()
        )
        if payment and payment.status == PaymentStatus.PENDING:
            payment.failure_reason = str(entity.get("error_description") or "payment failed")[:500]
            await db.commit()
        return {"status": "noted"}

    return {"status": "ignored"}
