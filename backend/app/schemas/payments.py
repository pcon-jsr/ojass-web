from pydantic import BaseModel, Field

from app.models import PaymentStatus


class OrderOut(BaseModel):
    order_id: str
    amount: int  # paise
    currency: str
    key_id: str  # public Razorpay key for the checkout widget


class PaymentStatusOut(BaseModel):
    paid: bool
    ojass_id: str | None
    last_status: PaymentStatus | None


class VerifyIn(BaseModel):
    """What Razorpay Checkout returns to the browser after a successful payment."""

    razorpay_order_id: str = Field(max_length=64)
    razorpay_payment_id: str = Field(max_length=64)
    razorpay_signature: str = Field(max_length=200)
