"""Every route: the inventory, who may call it, and hostile ids."""
import re

import pytest

from app.main import app

S, C, D, V = "admin", "coord", "desk", "viewer"
ALL = (S, C, D, V)
PUBLIC = """GET /|GET /health|GET /health/ready|POST /auth/signup/start|POST /auth/signup/complete
POST /auth/login|POST /auth/logout|POST /auth/forgot-password|POST /auth/reset-password
POST /admin/auth/login|POST /admin/auth/logout|GET /events|GET /events/{slug}|GET /events/{slug}/results
GET /sponsors|GET /accommodation/scan/{token}|POST /payments/webhook"""
CANDIDATE = """GET /me|POST /events/{event_id}/registration|DELETE /events/{event_id}/registration
GET /me/registrations|POST /teams|GET /me/teams|GET /teams/{team_id}|PATCH /teams/{team_id}
DELETE /teams/{team_id}|POST /teams/{team_id}/invites|GET /me/invites|POST /me/invites/{team_id}/accept
POST /me/invites/{team_id}/decline|DELETE /teams/{team_id}/members/{username}
DELETE /teams/{team_id}/membership|GET /teams/{team_id}/eligibility
POST /teams/{team_id}/events/{event_id}/registration|DELETE /teams/{team_id}/events/{event_id}/registration
POST /payments/orders|GET /payments/status|POST /payments/verify|GET /me/accommodation|PUT /me/avatar
GET /ambassador/me|GET /ambassador/referrals"""
# staff route -> roles allowed in at all (per-event ownership is tested with the events)
STAFF = {
    "GET /admin/me": ALL, "POST /admin/me/password": ALL,
    "GET /admin/staff": (S,), "POST /admin/staff": (S,), "PATCH /admin/staff/{staff_id}": (S,),
    "POST /admin/events": (S,), "GET /admin/events": ALL, "GET /admin/events/{event_id}": (S, V),
    "PATCH /admin/events/{event_id}": (S,), "PUT /admin/events/{event_id}/banner": (S,),
    "PUT /admin/events/{event_id}/coordinators": (S,),
    "GET /admin/events/{event_id}/registrations": (S, D, V),
    "GET /admin/events/{event_id}/registrations.csv": (S, V),
    "POST /admin/events/{event_id}/materials": (S,),
    "DELETE /admin/events/{event_id}/materials/{material_id}": (S,),
    "POST /admin/events/{event_id}/check-in": (S, D),
    "DELETE /admin/events/{event_id}/registrations/{registration_id}/check-in": (S, D),
    "GET /admin/events/{event_id}/results": (S, V), "PUT /admin/events/{event_id}/results": (S,),
    "POST /admin/events/{event_id}/results/publish": (S,),
    "GET /admin/candidates": (S, V), "GET /admin/candidates/{candidate_id}": (S, V),
    "PATCH /admin/candidates/{candidate_id}": (S,),
    "GET /admin/stats": (S, V), "GET /admin/audit-log": (S,),
    "GET /admin/payments": (S, V), "POST /admin/payments/{payment_id}/refund": (S,),
    "GET /admin/sponsors": (S, V), "POST /admin/sponsors": (S,), "PATCH /admin/sponsors/{sponsor_id}": (S,),
    "POST /admin/sponsors/{sponsor_id}/logo": (S,), "DELETE /admin/sponsors/{sponsor_id}": (S,),
    "GET /admin/accommodation": (S, V),
    "PUT /admin/candidates/{candidate_id}/accommodation": (S,),
    "DELETE /admin/candidates/{candidate_id}/accommodation": (S,),
    "GET /admin/ambassadors": (S, V), "POST /admin/ambassadors": (S,),
    "GET /admin/ambassadors/{ambassador_id}": (S, V), "PATCH /admin/ambassadors/{ambassador_id}": (S,),
    "GET /admin/ambassadors/{ambassador_id}/referrals": (S, V),
    "DELETE /admin/events/{event_id}": (S,),
}
PUB = re.split(r"[|\n]", PUBLIC)
CAND = re.split(r"[|\n]", CANDIDATE)
PROTECTED = CAND + list(STAFF)

# Bodies/forms that pass validation, so the permission check is what answers.
BODIES = {
    "PUT /me/avatar": {"files": {"file": ("a.png", b"\x89PNG\r\n\x1a\n0000")}},
    "POST /admin/me/password": {"json": {"current_password": "x", "new_password": "y"}},
    "POST /admin/staff": {"json": {"username": "newone", "role": "VIEWER", "password": "p"}},
    "PATCH /admin/staff/{staff_id}": {"json": {}},
    "POST /admin/events": {"json": {"slug": "abc", "name": "Abc", "category": "Verve"}},
    "PATCH /admin/events/{event_id}": {"json": {}},
    "PUT /admin/events/{event_id}/banner": {"files": {"file": ("a.png", b"x")}},
    "PUT /admin/events/{event_id}/coordinators": {"json": {"staff_ids": []}},
    "POST /admin/events/{event_id}/materials": {"data": {"title": "t"}, "files": {"file": ("a.txt", b"hi")}},
    "POST /admin/events/{event_id}/check-in": {"json": {"registration_id": 1}},
    "PUT /admin/events/{event_id}/results": {"json": {"entries": [{"registration_id": 1, "position": 1}]}},
    "PATCH /admin/candidates/{candidate_id}": {"json": {"is_active": True}},
    "POST /admin/sponsors": {"json": {"name": "Acme", "tier": "GOLD"}},
    "PATCH /admin/sponsors/{sponsor_id}": {"json": {}},
    "POST /admin/sponsors/{sponsor_id}/logo": {"files": {"file": ("a.png", b"x")}},
    "PUT /admin/candidates/{candidate_id}/accommodation": {"json": {"hostel": "H", "room_number": "1"}},
    "POST /admin/ambassadors": {"json": {"candidate": "nobody"}},
    "PATCH /admin/ambassadors/{ambassador_id}": {"json": {}},
    "POST /teams": {"json": {"name": "Team", "team_username": "team"}},
    "PATCH /teams/{team_id}": {"json": {"name": "New name"}},
    "POST /teams/{team_id}/invites": {"json": {"username": "someone"}},
    "POST /payments/verify": {"json": {"razorpay_order_id": "o", "razorpay_payment_id": "p", "razorpay_signature": "s"}},
}


async def call(client, route, headers=None, number="999999"):
    method, path = route.split(" ", 1)
    path = re.sub(r"\{(slug|token|username)\}", "nothing", path)
    path = re.sub(r"\{\w+\}", number, path)
    return await client.request(method, path, headers=headers or {}, **BODIES.get(route, {}))


def test_inventory_matches_the_application():
    """Fails when an endpoint is added or removed without updating these tables."""
    schema = app.openapi()["paths"]
    actual = {f"{m.upper()} {p}" for p, ops in schema.items() for m in ops}
    assert actual == set(PUB) | set(PROTECTED)


@pytest.mark.parametrize("route", PROTECTED)
@pytest.mark.parametrize("headers", [{}, {"authorization": "Bearer junk"}, {"authorization": "Basic abc"}],
                         ids=["none", "junk", "basic"])
async def test_needs_a_valid_token(client, gateway, route, headers):
    assert (await call(client, route, headers)).status_code == 401


@pytest.mark.parametrize("route", CAND)
async def test_staff_token_is_not_a_candidate_token(client, gateway, admin, route):
    assert (await call(client, route, admin.headers)).status_code == 401


@pytest.mark.parametrize("route", STAFF)
async def test_candidate_token_is_not_a_staff_token(client, gateway, alice, route):
    assert (await call(client, route, alice.headers)).status_code == 401


@pytest.mark.parametrize("role", ALL)
@pytest.mark.parametrize("route", STAFF)
async def test_role_permissions(client, gateway, factory, admin, coord, desk, viewer, route, role):
    actor = {S: admin, C: coord, D: desk, V: viewer}[role]
    event = await factory.event()  # not assigned to the coordinator
    method, path = route.split(" ", 1)
    r = await call(client, route, actor.headers,
                   number=str(event.id) if "{event_id}" in path else "999999")
    if role in STAFF[route]:
        # "current password is wrong" is also a 403, but not a role refusal
        assert r.status_code != 401 and "permission" not in r.text
    else:
        assert r.status_code == 403 and "permission" in r.text


@pytest.mark.parametrize("route", [r for r in PROTECTED if "_id}" in r])
async def test_non_numeric_id_is_422(client, gateway, admin, alice, route):
    who = alice if route in CAND else admin
    assert (await call(client, route, who.headers, number="abc")).status_code == 422
