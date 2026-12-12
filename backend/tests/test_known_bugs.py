"""Defects found while writing the suite. Tests without a marker are fixed and guard against regressions.
Each remaining one asserts the CORRECT behaviour and is marked xfail(strict),
so the run stays green until the bug is fixed; then it fails and you delete the marker."""
import asyncio

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Staff, StaffRole, Team
from tests.factories import scalar


def bug(why):
    return pytest.mark.xfail(strict=True, reason=why)


@pytest.mark.parametrize("path", ["/auth/login", "/admin/auth/login"])
async def test_long_login_identifier(client, path):
    r = await client.post(path, json={"identifier": "a" * 250, "password": "x"})
    assert r.status_code < 500


@pytest.mark.parametrize("path", ["/auth/signup/start", "/auth/forgot-password"])
async def test_long_email(client, path):
    email = "a" * 60 + "@" + ".".join(["b" * 60] * 3) + ".com"
    assert (await client.post(path, json={"email": email})).status_code < 500


async def test_nul_byte_in_login(client):
    r = await client.post("/auth/login", json={"identifier": "a\u0000b", "password": "x"})
    assert r.status_code < 500


@pytest.mark.parametrize("path", ["/admin/events/99999999999", "/admin/candidates/99999999999999999999"])
async def test_huge_id(client, admin, path):
    assert (await client.get(path, headers=admin.headers)).status_code < 500


async def test_non_ascii_checkout_signature(client, gateway, dave):
    o = (await client.post("/payments/orders", headers=dave.headers)).json()["order_id"]
    body = {"razorpay_order_id": o, "razorpay_payment_id": "p", "razorpay_signature": "é"}
    assert (await client.post("/payments/verify", headers=dave.headers, json=body)).status_code == 400


async def test_non_ascii_webhook_signature(client, gateway):
    r = await client.post("/payments/webhook", content=b"{}", headers={"x-razorpay-signature": b"\xe9"})
    assert r.status_code == 400


async def test_rename_to_blank(client, factory, alice):
    t = await factory.team(alice)
    assert (await client.patch(f"/teams/{t.id}", headers=alice.headers, json={"name": "    "})).status_code == 422


async def test_blank_sponsor_name(client, admin):
    r = await client.post("/admin/sponsors", headers=admin.headers, json={"name": "    ", "tier": "GOLD"})
    assert r.status_code == 422


async def test_old_reset_link_is_revoked(client, outbox, alice):
    for _ in range(2):
        await client.post("/auth/forgot-password", json={"email": alice.email})
    old, new = outbox[0].token, outbox[1].token
    await client.post("/auth/reset-password", json={"token": new, "new_password": "brandnew123"})
    r = await client.post("/auth/reset-password", json={"token": old, "new_password": "attacker123"})
    assert r.status_code == 400


async def test_coordinator_cannot_list_accommodation(client, coord):
    assert (await client.get("/admin/accommodation", headers=coord.headers)).status_code == 403


async def test_accommodation_search_is_literal(client, admin, alice):
    r = await client.get("/admin/accommodation?q=%25", headers=admin.headers)
    assert r.json() == []


def hold_after_flush(monkeypatch):
    """Let two requests both get past their write before either commits (if the code allows that)."""
    arrived, both, real = [], asyncio.Event(), AsyncSession.flush

    async def flush(self, *a, **k):
        await real(self, *a, **k)
        arrived.append(1)
        if len(arrived) == 2:
            both.set()
        try:
            await asyncio.wait_for(both.wait(), 1)
        except TimeoutError:  # the other request is waiting on a lock, which is what a fix looks like
            pass

    monkeypatch.setattr(AsyncSession, "flush", flush)


async def test_race_last_superadmin(client, factory, monkeypatch):
    a, b = await factory.staff(), await factory.staff()
    hold_after_flush(monkeypatch)
    await asyncio.gather(client.patch(f"/admin/staff/{b.id}", headers=a.headers, json={"is_active": False}),
                         client.patch(f"/admin/staff/{a.id}", headers=b.headers, json={"is_active": False}))
    active = select(func.count()).select_from(Staff).where(Staff.is_active.is_(True),
                                                           Staff.role == StaffRole.SUPERADMIN)
    assert await scalar(active) >= 1


async def test_race_team_limit(client, factory, alice, monkeypatch):
    for _ in range(9):
        await factory.team(alice)
    hold_after_flush(monkeypatch)
    await asyncio.gather(*(client.post("/teams", headers=alice.headers,
                                       json={"name": "Race", "team_username": f"race{i}"}) for i in range(2)))
    assert await scalar(select(func.count()).select_from(Team)) <= 10


async def test_race_login_rate_limit(client, alice):
    results = await asyncio.gather(*(client.post("/auth/login", json={"identifier": "alice", "password": "no"})
                                     for _ in range(30)))
    assert [r.status_code for r in results].count(401) <= 5


async def test_nul_and_huge_values_elsewhere(client, admin, factory):
    e = await factory.event()
    r = await client.post("/admin/sponsors", headers=admin.headers, json={"name": "a\u0000b", "tier": "GOLD"})
    assert r.status_code == 422
    r = await client.put(f"/admin/events/{e.id}/results", headers=admin.headers,
                         json={"entries": [{"registration_id": 10**20}]})
    assert r.status_code == 422
    assert (await client.get("/events/a%00b")).status_code == 422
