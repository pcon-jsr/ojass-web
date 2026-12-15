"""Code that no HTTP route reaches in the other tests: gateway client, email, scripts, setup."""
import logging
import smtplib
import sys

import httpx
import pytest
from sqlalchemy import func, select

from app import bootstrap, create_staff, ratelimit, reconcile, security
from app.config import Settings, settings
from app.email import send_email as real_send_email  # bound before the outbox patches module attributes
from app.models import RateLimitHit, Staff
from app.payments import gateway as gw_module
from app.payments.gateway import GatewayError, RazorpayGateway
from tests.factories import execute, scalar
from tests.util import when


async def test_health_and_home(client):
    assert (await client.get("/health")).json() == {"status": "ok"}
    assert (await client.get("/health/ready")).status_code == 200
    assert (await client.get("/")).status_code == 200
    assert (await client.get("/docs")).status_code == 404  # only in dev


async def test_ready_when_db_down(client, broken_db):
    assert (await client.get("/health/ready")).status_code == 503


async def test_cors(client):
    r = await client.options("/events", headers={"origin": "http://frontend.test",
                                                 "access-control-request-method": "GET"})
    assert r.headers["access-control-allow-origin"] == "http://frontend.test"
    r = await client.get("/events", headers={"origin": "http://evil.test"})
    assert "access-control-allow-origin" not in r.headers


@pytest.fixture
def razorpay(monkeypatch):
    seen, reply = [], {"status": 200, "json": {"id": "x_1", "items": [{"a": 1}]}}
    real = httpx.AsyncClient

    def handler(request):
        seen.append(request)
        if "content" in reply:
            return httpx.Response(reply["status"], content=reply["content"])
        return httpx.Response(reply["status"], json=reply["json"])

    monkeypatch.setattr(gw_module.httpx, "AsyncClient",
                        lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    return RazorpayGateway("k", "s", "w"), seen, reply


async def test_gateway_calls(razorpay):
    gw, seen, _ = razorpay
    assert await gw.create_order(amount=100, currency="INR", receipt="r", notes={}) == "x_1"
    assert await gw.order_payments("o") == [{"a": 1}]
    assert await gw.refund_payment("p") == "x_1"
    assert (await gw.fetch_payment("p"))["id"] == "x_1"
    assert [(r.method, r.url.path) for r in seen] == [
        ("POST", "/v1/orders"), ("GET", "/v1/orders/o/payments"),
        ("POST", "/v1/payments/p/refund"), ("GET", "/v1/payments/p")]


@pytest.mark.parametrize("bad", [{"status": 500}, {"content": b"not json"}])
async def test_gateway_errors(razorpay, bad):
    gw, _, reply = razorpay
    reply.update(bad)
    with pytest.raises(GatewayError):
        await gw.fetch_payment("p")


def test_webhook_refused_without_secret():
    assert not RazorpayGateway("k", "s", "").verify_webhook(b"x", "sig")


class FakeSMTP:
    log: list = []
    fail = False

    def __init__(self, host, port, timeout):
        self.log.append(("connect", port))

    def starttls(self):
        self.log.append("tls")

    def login(self, user, password):
        self.log.append("login")

    def send_message(self, msg):
        if self.fail:
            raise OSError("down")
        self.log.append(("send", msg["To"]))

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


@pytest.mark.parametrize("port,user,steps", [(587, "u", [("connect", 587), "tls", "login", ("send", "a@b.co")]),
                                             (465, "", [("connect", 465), ("send", "a@b.co")])])
def test_email_smtp(monkeypatch, port, user, steps):
    FakeSMTP.log, FakeSMTP.fail = [], False
    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeSMTP)
    for k, v in (("smtp_host", "mail"), ("smtp_port", port), ("smtp_user", user)):
        monkeypatch.setattr(settings, k, v)
    real_send_email("a@b.co", "s", "b")
    assert FakeSMTP.log == steps
    FakeSMTP.fail = True
    real_send_email("a@b.co", "s", "b")  # failure is logged, never raised


def test_email_without_smtp_is_logged(caplog):
    with caplog.at_level(logging.INFO, logger="email"):
        real_send_email("a@b.co", "subject", "body")
    assert "not sent" in caplog.text


async def test_password_and_tokens():
    h = await security.hash_password("pässword 🔑")
    assert await security.verify_password(h, "pässword 🔑")
    assert not await security.verify_password(h, "nope")
    assert not await security.verify_password("garbage", "x")
    assert security.new_token() != security.new_token() and len(security.hash_token("a")) == 64


def test_settings_bounds_and_cors_list():
    s = Settings(database_url="x", cors_origins=" a , ,b ")
    assert s.cors_origin_list == ["a", "b"]
    for bad in ({"registration_fee_paise": 99}, {"max_upload_mb": 0}, {"max_upload_mb": 51}):
        with pytest.raises(ValueError):
            Settings(database_url="x", **bad)


async def test_ratelimit_window_and_cleanup(db, monkeypatch):
    await ratelimit.record(db, "k")
    assert await ratelimit.too_many(db, "k", 1, 60)
    await execute(RateLimitHit.__table__.update().values(created_at=when(days=-2)))
    assert not await ratelimit.too_many(db, "k", 1, 60)
    monkeypatch.setattr(ratelimit.random, "random", lambda: 0.0)
    await ratelimit.record(db, "j")
    assert await scalar(select(func.count()).select_from(RateLimitHit)) == 1


async def test_reconcile_script_sends_receipt(client, gateway, outbox, dave, factory, monkeypatch):
    o = (await client.post("/payments/orders", headers=dave.headers)).json()["order_id"]
    gateway.pay(o)
    await factory.age_pending_payments()
    monkeypatch.setattr(reconcile, "get_gateway", lambda: gateway)
    await reconcile.main(loop=False)
    assert outbox[-1].to == dave.email


async def run_cli(monkeypatch, username, *passwords):
    answers = iter(passwords)
    monkeypatch.setattr(sys, "argv", ["x", "--username", username, "--role", "SUPERADMIN"])
    monkeypatch.setattr(create_staff.getpass, "getpass", lambda *_: next(answers))
    await create_staff.main()


async def test_create_staff_cli(monkeypatch):
    await run_cli(monkeypatch, " Boss ", "p", "p")
    assert await scalar(select(Staff.username)) == "boss"
    for name, passwords in (("boss", ("p", "p")), ("x", ("",)), ("y", ("a", "b"))):
        with pytest.raises(SystemExit):
            await run_cli(monkeypatch, name, *passwords)


async def test_bootstrap_creates_tables_and_first_admin_once(monkeypatch):
    monkeypatch.setattr(settings, "admin_username", " Boss ")
    monkeypatch.setattr(settings, "admin_password", "secret-pass")
    await bootstrap.main()
    assert await scalar(select(Staff.username)) == "boss"
    assert (await scalar(select(Staff.role))).value == "SUPERADMIN"
    assert await security.verify_password(await scalar(select(Staff.password_hash)), "secret-pass")
    monkeypatch.setattr(settings, "admin_username", "other")
    await bootstrap.main()  # starting again changes nothing
    assert await scalar(select(func.count()).select_from(Staff)) == 1


async def test_bootstrap_without_admin_settings_creates_nobody(monkeypatch, caplog):
    monkeypatch.setattr(settings, "admin_username", "")
    monkeypatch.setattr(settings, "admin_password", "")
    with caplog.at_level(logging.WARNING, logger="bootstrap"):
        await bootstrap.main()
    assert await scalar(select(func.count()).select_from(Staff)) == 0
    assert "ADMIN_USERNAME" in caplog.text
