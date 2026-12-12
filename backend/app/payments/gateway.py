"""Razorpay client. Only this file knows about Razorpay's API."""
import hashlib
import hmac

import httpx
from fastapi import HTTPException

from app.config import settings

class GatewayError(Exception):
    pass

class RazorpayGateway:
    base_url = "https://api.razorpay.com/v1"

    def __init__(self, key_id: str, key_secret: str, webhook_secret: str):
        self.key_id = key_id
        self._key_secret = key_secret
        self._webhook_secret = webhook_secret

    async def _request(self, method: str, path: str, **kwargs) -> dict:
        try:
            async with httpx.AsyncClient(auth=(self.key_id, self._key_secret), timeout=15) as http:
                r = await http.request(method, f"{self.base_url}{path}", **kwargs)
            r.raise_for_status()
            return r.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise GatewayError(str(exc)) from exc

    async def create_order(self, *, amount: int, currency: str, receipt: str, notes: dict) -> str:
        data = await self._request(
            "POST", "/orders",
            json={"amount": amount, "currency": currency, "receipt": receipt, "notes": notes},
        )
        return data["id"]

    async def order_payments(self, order_id: str) -> list[dict]:
        data = await self._request("GET", f"/orders/{order_id}/payments")
        return data.get("items", [])

    async def refund_payment(self, payment_id: str, *, notes: dict | None = None) -> str:
        """Full refund of a captured payment. Returns the refund id."""
        data = await self._request("POST", f"/payments/{payment_id}/refund", json={"notes": notes or {}})
        return data["id"]

    async def fetch_payment(self, payment_id: str) -> dict:
        return await self._request("GET", f"/payments/{payment_id}")

    def verify_checkout_signature(self, order_id: str, payment_id: str, signature: str) -> bool:
        """The signature Razorpay Checkout hands the browser: HMAC of order_id|payment_id with the key secret."""
        expected = hmac.new(self._key_secret.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected.encode(), (signature or "").encode(errors="replace"))

    def verify_webhook(self, body: bytes, signature: str) -> bool:
        """The signature is HMAC-SHA256 of the RAW request body with the webhook secret."""
        if not self._webhook_secret or not signature:
            return False
        expected = hmac.new(self._webhook_secret.encode(), body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected.encode(), signature.encode(errors="replace"))

def get_gateway() -> RazorpayGateway:
    if not (settings.razorpay_key_id and settings.razorpay_key_secret):
        raise HTTPException(status_code=503, detail="Payments are not configured")
    return RazorpayGateway(
        settings.razorpay_key_id, settings.razorpay_key_secret, settings.razorpay_webhook_secret
    )
