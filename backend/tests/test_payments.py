import asyncio

import pytest
from sqlalchemy import func, select

from app.db import SessionLocal
from app.models import AuditLog, Candidate, Payment, PaymentStatus as PS
from app.payments.service import reconcile_pending, settle_payment
from tests.factories import execute, scalar, scalars
from tests.util import when


async def order(client, who):
    r = await client.post("/payments/orders", headers=who.headers)
    assert r.status_code == 200, r.text
    return r.json()


def hook(client, gw, payload):
    return client.post("/payments/webhook", **gw.signed(payload))


def event(entity, name="payment.captured"):
    return {"event": name, "payload": {"payment": {"entity": entity}}}


async def test_order_amount_reuse_and_status(client, gateway, dave, factory):
    first = await order(client, dave)
    assert (first["amount"], first["currency"], first["key_id"]) == (50000, "INR", "rzp_test_unit")
    assert await order(client, dave) == first and len(gateway.orders) == 1
    st = (await client.get("/payments/status", headers=dave.headers)).json()
    assert st == {"paid": False, "ojass_id": None, "last_status": "PENDING"}
    nit = await factory.candidate(is_nitjsr=True)
    assert (await order(client, nit))["amount"] == 30000
    await factory.age_pending_payments(hours=2)
    assert (await order(client, dave))["order_id"] != first["order_id"]


async def test_order_refusals(client, gateway, alice, factory):
    unverified = await factory.candidate(verified=False)
    assert (await client.post("/payments/orders", headers=unverified.headers)).status_code == 403
    assert (await client.post("/payments/orders", headers=alice.headers)).status_code == 409
    fresh = await factory.candidate()
    gateway.fail = True
    assert (await client.post("/payments/orders", headers=fresh.headers)).status_code == 502
    for _ in range(9):
        await client.post("/payments/orders", headers=fresh.headers)
    assert (await client.post("/payments/orders", headers=fresh.headers)).status_code == 429


async def test_not_configured_is_503(client, dave, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "razorpay_key_id", "")
    assert (await client.post("/payments/orders", headers=dave.headers)).status_code == 503


async def test_verify_settles_once(client, gateway, outbox, dave):
    o = (await order(client, dave))["order_id"]
    gateway.pay(o)
    body = gateway.checkout(o, "pay_1")
    r = await client.post("/payments/verify", headers=dave.headers, json=body)
    assert r.json() == {"paid": True, "ojass_id": "OJASS2700001", "last_status": "SUCCESS"}
    assert (await client.post("/payments/verify", headers=dave.headers, json=body)).status_code == 200
    assert len(outbox) == 1


async def test_verify_refusals(client, gateway, dave, factory):
    o = (await order(client, dave))["order_id"]
    other = await factory.candidate()
    post = lambda who, body: client.post("/payments/verify", headers=who.headers, json=body)
    assert (await post(other, gateway.checkout(o, "pay_1"))).status_code == 404
    bad = {**gateway.checkout(o, "pay_1"), "razorpay_signature": "0" * 64}
    assert (await post(dave, bad)).status_code == 400
    assert (await post(dave, gateway.checkout(o, "pay_1"))).status_code == 502  # gateway does not know it
    gateway.pay(o, status="authorized")
    assert (await post(dave, gateway.checkout(o, "pay_1"))).status_code == 409
    gateway.pay("order_else", payment_id="pay_2")
    assert (await post(dave, gateway.checkout(o, "pay_2"))).status_code == 409


@pytest.mark.parametrize("field,length", [("razorpay_order_id", 65), ("razorpay_payment_id", 65),
                                          ("razorpay_signature", 201)])
async def test_verify_validation(client, gateway, dave, field, length):
    body = {**gateway.checkout("o", "p"), field: "x" * length}
    assert (await client.post("/payments/verify", headers=dave.headers, json=body)).status_code == 422


@pytest.mark.parametrize("amount,currency", [(1, "INR"), (50000, "USD")])
async def test_amount_mismatch_never_settles(client, gateway, outbox, dave, amount, currency):
    o = (await order(client, dave))["order_id"]
    info = gateway.pay(o, amount=amount, currency=currency)
    r = await hook(client, gateway, event(info))
    assert r.json() == {"status": "amount_mismatch"}
    assert await scalar(select(Candidate.ojass_id).where(Candidate.id == dave.id)) is None and not outbox


async def test_webhook_outcomes(client, gateway, outbox, dave):
    o = (await order(client, dave))["order_id"]
    info = gateway.pay(o)
    assert (await hook(client, gateway, event(info, "order.paid"))).json() == {"status": "settled"}
    assert (await hook(client, gateway, event(info))).json() == {"status": "already_settled"}
    assert (await hook(client, gateway, event({**info, "order_id": "zzz"}))).json() == {"status": "unknown_order"}
    assert len(outbox) == 1


async def test_duplicate_payment_is_flagged(client, gateway, dave, factory):
    o1 = (await order(client, dave))["order_id"]
    await factory.age_pending_payments()
    o2 = (await order(client, dave))["order_id"]
    await hook(client, gateway, event(gateway.pay(o1, "pay_a")))
    r = await hook(client, gateway, event(gateway.pay(o2, "pay_b")))
    assert r.json() == {"status": "duplicate_payment"}
    assert await scalar(select(func.count()).select_from(Payment).where(Payment.status == PS.SUCCESS)) == 1


async def test_concurrent_webhooks_issue_one_id(client, gateway, outbox, dave):
    info = gateway.pay((await order(client, dave))["order_id"])
    results = await asyncio.gather(*(hook(client, gateway, event(info)) for _ in range(6)))
    assert [r.json()["status"] for r in results].count("settled") == 1
    assert len(outbox) == 1
    assert await scalar(select(func.count()).select_from(AuditLog).where(AuditLog.action == "payment.settled")) == 1


@pytest.mark.parametrize("payload", [b"not json", b"[]", b"{}", {"event": "x"}, event({}, "refund.created"),
                                     event({"status": "created"})])
async def test_webhook_ignores_unused_events(client, gateway, payload):
    r = await hook(client, gateway, payload)
    assert (r.status_code, r.json()) == (200, {"status": "ignored"})


@pytest.mark.parametrize("headers", [{}, {"x-razorpay-signature": ""}, {"x-razorpay-signature": "0" * 64}])
async def test_webhook_bad_signature(client, gateway, headers):
    assert (await client.post("/payments/webhook", content=b"{}", headers=headers)).status_code == 400


async def test_payment_failed_keeps_order_pending(client, gateway, dave):
    o = (await order(client, dave))["order_id"]
    r = await hook(client, gateway, event({"order_id": o, "error_description": "x" * 900}, "payment.failed"))
    assert r.json() == {"status": "noted"}
    reason, status = await scalar(select(Payment.failure_reason)), await scalar(select(Payment.status))
    assert len(reason) == 500 and status == PS.PENDING
    await hook(client, gateway, event({"order_id": o}, "payment.failed"))
    assert await scalar(select(Payment.failure_reason)) == "payment failed"
    assert (await hook(client, gateway, event({"order_id": "nope"}, "payment.failed"))).status_code == 200


async def test_reconcile(client, gateway, factory):
    people = [await factory.candidate() for _ in range(3)]
    orders = [(await order(client, p))["order_id"] for p in people]
    gateway.pay(orders[0])
    await factory.age_pending_payments(hours=49)
    young = await factory.candidate()
    await order(client, young)
    real = gateway.order_payments

    async def flaky(order_id):
        if order_id == orders[2]:
            raise RuntimeError("boom")
        return await real(order_id)

    gateway.order_payments = flaky
    async with SessionLocal() as db:
        results = await reconcile_pending(db, gateway)
    assert [r.status for r in results] == ["settled"]
    statuses = dict([(p.gateway_order_id, p.status) for p in await scalars(select(Payment))])
    assert [statuses[o] for o in orders] == [PS.SUCCESS, PS.FAILED, PS.PENDING]
    assert list(statuses.values()).count(PS.PENDING) == 2


async def test_settle_refunded_is_left_alone(dave, client, gateway):
    o = (await order(client, dave))["order_id"]
    await execute(Payment.__table__.update().values(status=PS.REFUNDED))
    async with SessionLocal() as db:
        r = await settle_payment(db, order_id=o, gateway_payment_id="p", amount=50000, currency="INR")
    assert r.status == "already_settled"
