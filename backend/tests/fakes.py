"""Stand-ins for Razorpay and email. Signatures are checked with the real HMAC code."""
import hashlib
import hmac
import json
import re
from dataclasses import dataclass

from app.payments.gateway import GatewayError, RazorpayGateway


class FakeGateway(RazorpayGateway):
    def __init__(self):
        super().__init__("rzp_test_unit", "unit_key_secret", "unit_webhook_secret")
        self.orders, self.refunds, self.payments, self.by_order = [], [], {}, {}
        self.fail = False

    def _maybe_fail(self):
        if self.fail:
            raise GatewayError("gateway down")

    async def create_order(self, *, amount, currency, receipt, notes):
        self._maybe_fail()
        self.orders.append({"amount": amount, "currency": currency, "receipt": receipt, "notes": notes})
        return f"order_{len(self.orders)}"

    async def fetch_payment(self, payment_id):
        self._maybe_fail()
        if payment_id not in self.payments:
            raise GatewayError("unknown payment")
        return self.payments[payment_id]

    async def order_payments(self, order_id):
        self._maybe_fail()
        return self.by_order.get(order_id, [])

    async def refund_payment(self, payment_id, *, notes=None):
        self._maybe_fail()
        self.refunds.append(payment_id)
        return f"rfnd_{len(self.refunds)}"

    # helpers for tests
    def pay(self, order_id, payment_id="pay_1", amount=50000, currency="INR", status="captured"):
        info = {"id": payment_id, "order_id": order_id, "amount": amount, "currency": currency, "status": status}
        self.payments[payment_id] = info
        self.by_order.setdefault(order_id, []).append(info)
        return info

    def checkout(self, order_id, payment_id):
        sig = hmac.new(b"unit_key_secret", f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
        return {"razorpay_order_id": order_id, "razorpay_payment_id": payment_id, "razorpay_signature": sig}

    @staticmethod
    def signed(payload):
        body = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
        sig = hmac.new(b"unit_webhook_secret", body, hashlib.sha256).hexdigest()
        return {"content": body, "headers": {"x-razorpay-signature": sig}}


@dataclass
class Mail:
    to: str
    subject: str
    body: str

    @property
    def token(self) -> str:
        return re.search(r"token=([\w-]+)", self.body).group(1)


class Outbox(list):
    def send(self, to, subject, body):
        self.append(Mail(to, subject, body))
