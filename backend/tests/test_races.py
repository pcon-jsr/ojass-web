"""Fallbacks that only run when two requests collide, forced deterministically."""
import runpy
from pathlib import Path

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.deps import current_staff
from app.main import app
from app.models import Staff, StaffRole
from app.payments.gateway import get_gateway


def collide(monkeypatch, method, *, after_real=False):
    real = getattr(AsyncSession, method)

    async def fail(self, *a, **k):
        if after_real:  # "the other request" wrote the row first
            await real(self, *a, **k)
        raise IntegrityError("stmt", {}, Exception("duplicate"))

    monkeypatch.setattr(AsyncSession, method, fail)


async def test_signup_collision(client, outbox, monkeypatch):
    await client.post("/auth/signup/start", json={"email": "n@gmail.com"})
    collide(monkeypatch, "flush")
    r = await client.post("/auth/signup/complete", json={
        "token": outbox[-1].token, "name": "New", "username": "newbie", "password": "password123",
        "gender": "M", "college": "ABC"})
    assert r.status_code == 409


async def test_event_registration_collision(client, factory, alice, monkeypatch):
    e = await factory.event()
    collide(monkeypatch, "commit")
    assert (await client.post(f"/events/{e.id}/registration", headers=alice.headers)).status_code == 409


async def test_team_registration_collision(client, factory, alice, bob, monkeypatch):
    t, e = await factory.team(alice, bob), await factory.event(team=True)
    collide(monkeypatch, "commit")
    r = await client.post(f"/teams/{t.id}/events/{e.id}/registration", headers=alice.headers)
    assert r.status_code == 409


async def test_accommodation_pass_collision(client, alice, monkeypatch):
    collide(monkeypatch, "commit", after_real=True)
    r = await client.get("/me/accommodation", headers=alice.headers)
    assert r.status_code == 200 and r.json()["qr_token"]


async def test_room_allot_collision(client, admin, alice, monkeypatch):
    collide(monkeypatch, "commit")
    r = await client.put(f"/admin/candidates/{alice.id}/accommodation", headers=admin.headers,
                         json={"hostel": "H", "room_number": "1"})
    assert r.status_code == 409


async def test_last_superadmin_is_protected(client, admin):
    app.dependency_overrides[current_staff] = lambda: Staff(id=999, role=StaffRole.SUPERADMIN, is_active=True)
    try:
        r = await client.patch(f"/admin/staff/{admin.id}", headers=admin.headers, json={"is_active": False})
    finally:
        app.dependency_overrides.pop(current_staff)
    assert r.status_code == 409 and "SUPERADMIN" in r.text


async def test_logo_cleanup_error_is_ignored(client, admin, monkeypatch):
    s = (await client.post("/admin/sponsors", headers=admin.headers, json={"name": "Ab", "tier": "GOLD"})).json()
    url = f"/admin/sponsors/{s['id']}"
    await client.post(url + "/logo", headers=admin.headers, files={"file": ("a.jpg", b"\xff\xd8\xff")})

    def denied(*a, **k):
        raise OSError("read-only")

    monkeypatch.setattr(Path, "unlink", denied)
    assert (await client.delete(url, headers=admin.headers)).status_code == 204


def test_configured_gateway():
    assert get_gateway().key_id == settings.razorpay_key_id


def test_pooled_engine_outside_tests(monkeypatch):
    monkeypatch.setattr(settings, "env", "prod")
    assert runpy.run_path("app/db.py")["engine"].pool.size() == 5
