import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import audit
from app.db import get_session
from app.deps import require_roles
from app.models import ActorType, Candidate, Payment, PaymentStatus, Staff, StaffRole
from app.payments.gateway import GatewayError, RazorpayGateway, get_gateway
from app.routers.auth import client_ip
from app.schemas.admin import CandidateRef, PaymentAdminOut

log = logging.getLogger("payments")
router = APIRouter(prefix="/admin/payments", tags=["admin-payments"])

SEE = require_roles(StaffRole.SUPERADMIN, StaffRole.VIEWER)
SUPER = require_roles(StaffRole.SUPERADMIN)

DUPLICATE = "duplicate_payment_needs_refund"


def _out(p: Payment, c: Candidate) -> PaymentAdminOut:
    return PaymentAdminOut(
        id=p.id, status=p.status, amount=p.amount, currency=p.currency, gateway_order_id=p.gateway_order_id,
        gateway_payment_id=p.gateway_payment_id, failure_reason=p.failure_reason, created_at=p.created_at,
        candidate=CandidateRef(id=c.id, username=c.username, name=c.name, ojass_id=c.ojass_id, is_nitjsr=c.is_nitjsr),
    )


@router.get("", response_model=list[PaymentAdminOut])
async def list_payments(
    status: PaymentStatus | None = None,
    flagged: bool = Query(False, description="only payments that need attention (duplicates, amount mismatches)"),
    candidate_id: int | None = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    staff: Staff = Depends(SEE),
    db: AsyncSession = Depends(get_session),
):
    q = select(Payment, Candidate).join(Candidate, Candidate.id == Payment.candidate_id)
    if status:
        q = q.where(Payment.status == status)
    if candidate_id:
        q = q.where(Payment.candidate_id == candidate_id)
    if flagged:
        q = q.where(or_(Payment.failure_reason.like("duplicate_payment%"), Payment.failure_reason.like("amount_mismatch%")),
                    Payment.status == PaymentStatus.PENDING)
    rows = (await db.execute(q.order_by(Payment.created_at.desc(), Payment.id.desc()).limit(limit).offset(offset))).all()
    return [_out(p, c) for p, c in rows]


@router.post("/{payment_id}/refund", response_model=PaymentAdminOut)
async def refund_duplicate(
    payment_id: int, request: Request,
    staff: Staff = Depends(SUPER), db: AsyncSession = Depends(get_session),
    gateway: RazorpayGateway = Depends(get_gateway),
):
    """Refund a payment that was flagged as a duplicate (the candidate paid twice). Full refund via the gateway.

    Refunding a candidate's only successful payment is not done here: do it in the Razorpay dashboard.
    """
    p = await db.scalar(select(Payment).where(Payment.id == payment_id).with_for_update())
    if p is None:
        raise HTTPException(status_code=404, detail="Payment not found")
    if p.status != PaymentStatus.PENDING or p.failure_reason != DUPLICATE or not p.gateway_payment_id:
        raise HTTPException(status_code=409, detail="Only payments flagged as duplicates can be refunded here")
    try:
        refund_id = await gateway.refund_payment(p.gateway_payment_id, notes={"reason": "duplicate payment"})
    except GatewayError:
        log.exception("refund failed for payment %s", p.id)
        raise HTTPException(status_code=502, detail="The payment gateway refused or could not process the refund")
    p.status = PaymentStatus.REFUNDED
    p.failure_reason = "duplicate_payment_refunded"
    audit(db, action="payment.refunded", entity="payment", entity_id=p.id, actor_type=ActorType.STAFF,
          actor_id=staff.id, after={"refund_id": refund_id, "gateway_payment_id": p.gateway_payment_id,
                                    "amount": p.amount}, ip=client_ip(request))
    await db.commit()
    c = await db.get(Candidate, p.candidate_id)
    return _out(p, c)
