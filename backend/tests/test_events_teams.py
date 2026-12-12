import asyncio

import pytest
from sqlalchemy import func, select

from app.models import (Event, EventStatus, Registration, RegistrationStatus as RS, Team, TeamMember, TeamStatus)
from tests.factories import execute, scalar
from tests.util import when


async def set_(model, id_, **values):
    await execute(model.__table__.update().where(model.id == id_).values(**values))


def reg(client, who, e):
    return client.post(f"/events/{e.id}/registration", headers=who.headers)


def unreg(client, who, e):
    return client.delete(f"/events/{e.id}/registration", headers=who.headers)


def treg(client, who, t, e):
    return client.post(f"/teams/{t.id}/events/{e.id}/registration", headers=who.headers)


def tunreg(client, who, t, e):
    return client.delete(f"/teams/{t.id}/events/{e.id}/registration", headers=who.headers)


# ---------- public ----------
async def test_listing_filters_paging_and_drafts(client, factory):
    await factory.event("aaa")
    await factory.event("bbb", category="CULTURAL", status=EventStatus.CLOSED, max_participants=5)
    await factory.event("ccc", status=EventStatus.DRAFT)

    async def slugs(qs=""):
        return [e["slug"] for e in (await client.get("/events" + qs)).json()]

    assert await slugs() == ["aaa", "bbb"]
    assert await slugs("?category=CULTURAL") == ["bbb"]
    assert await slugs("?status=OPEN") == ["aaa"]
    assert await slugs("?status=DRAFT") == []
    assert await slugs("?limit=1&offset=1") == ["bbb"]
    assert await slugs("?offset=10") == []
    assert (await client.get("/events/bbb")).json()["spots_left"] == 5
    for missing in ("ccc", "nope"):
        assert (await client.get(f"/events/{missing}")).status_code == 404


@pytest.mark.parametrize("qs", ["limit=0", "limit=101", "offset=-1", "category=X", "status=x", "limit=a"])
async def test_listing_bad_query(client, qs):
    assert (await client.get(f"/events?{qs}")).status_code == 422


# ---------- individual registration ----------
async def test_register_withdraw_register_again(client, factory, alice):
    e = await factory.event()
    first = await reg(client, alice, e)
    assert first.status_code == 201
    assert (await reg(client, alice, e)).status_code == 409
    assert [r["event"]["slug"] for r in (await client.get("/me/registrations", headers=alice.headers)).json()] == [e.slug]
    assert (await unreg(client, alice, e)).status_code == 204
    assert (await unreg(client, alice, e)).status_code == 404
    assert (await client.get("/me/registrations", headers=alice.headers)).json() == []
    assert (await reg(client, alice, e)).json()["id"] == first.json()["id"]


@pytest.mark.parametrize("kwargs,code", [
    ({"status": EventStatus.DRAFT}, 404), ({"status": EventStatus.CLOSED}, 409),
    ({"status": EventStatus.CANCELLED}, 409), ({"status": EventStatus.COMPLETED}, 409),
    ({"status": EventStatus.ONGOING}, 409), ({"team": True}, 409), ({"deadline": when(seconds=-1)}, 409),
])
async def test_register_refused(client, factory, alice, kwargs, code):
    assert (await reg(client, alice, await factory.event(**kwargs))).status_code == code


async def test_register_needs_verified_and_paid(client, factory, dave):
    e = await factory.event()
    unverified = await factory.candidate(verified=False, paid=True)
    for who in (dave, unverified):
        assert (await reg(client, who, e)).status_code == 403


async def test_register_disqualified_and_missing(client, factory, alice):
    e = await factory.event()
    await factory.register(alice, e, status=RS.DISQUALIFIED)
    assert (await reg(client, alice, e)).status_code == 403
    r = await client.post("/events/999999/registration", headers=alice.headers)
    assert r.status_code == 404


async def test_capacity_frees_up_after_withdrawal(client, factory, alice, bob):
    e = await factory.event(max_participants=1)
    assert (await reg(client, alice, e)).status_code == 201
    assert (await reg(client, bob, e)).status_code == 409
    await unreg(client, alice, e)
    assert (await reg(client, bob, e)).status_code == 201


async def test_capacity_cannot_be_raced(client, factory):
    e = await factory.event(max_participants=2)
    people = [await factory.candidate(paid=True) for _ in range(8)]
    results = await asyncio.gather(*(reg(client, p, e) for p in people))
    assert sorted(r.status_code for r in results) == [201, 201] + [409] * 6


async def test_same_person_double_click(client, factory, alice):
    e = await factory.event()
    results = await asyncio.gather(*(reg(client, alice, e) for _ in range(5)))
    assert sorted(r.status_code for r in results) == [201] + [409] * 4


@pytest.mark.parametrize("why", ["deadline", "position"])
async def test_withdrawal_closed(client, factory, alice, why):
    e = await factory.event()
    rid = await factory.register(alice, e)
    if why == "deadline":
        await set_(Event, e.id, registration_deadline=when(seconds=-1))
    else:
        await set_(Registration, rid, position=1)
    assert (await unreg(client, alice, e)).status_code == 409


# ---------- teams ----------
async def test_team_lifecycle(client, outbox, alice, bob):
    r = await client.post("/teams", headers=alice.headers, json={"name": " Rockets ", "team_username": " ROCKETS "})
    assert r.status_code == 201
    tid = r.json()["id"]
    assert (r.json()["name"], r.json()["team_username"]) == ("Rockets", "rockets")
    url = f"/teams/{tid}"
    assert (await client.get(url, headers=bob.headers)).status_code == 404
    inv = await client.post(url + "/invites", headers=alice.headers, json={"username": " BOB "})
    assert inv.status_code == 201 and outbox[-1].to == bob.email
    assert (await client.post(url + "/invites", headers=alice.headers, json={"username": "bob"})).status_code == 409
    assert (await client.get(url, headers=bob.headers)).status_code == 404  # invited is not a member
    assert (await client.get("/me/invites", headers=bob.headers)).json()[0]["invited_by"] == "alice"
    assert len((await client.get(url, headers=alice.headers)).json()["pending_invites"]) == 1
    acc = await client.post(f"/me/invites/{tid}/accept", headers=bob.headers)
    assert acc.json()["member_count"] == 2
    assert (await client.post(f"/me/invites/{tid}/accept", headers=bob.headers)).status_code == 404
    again = await client.post(url + "/invites", headers=alice.headers, json={"username": "bob"})
    assert again.json()["detail"] == "Already a member of this team"
    assert (await client.get("/me/teams", headers=bob.headers)).json()[0]["is_leader"] is False
    ren = await client.patch(url, headers=alice.headers, json={"name": "Comets"})
    assert ren.json()["name"] == "Comets"
    assert (await client.delete(url + "/membership", headers=bob.headers)).status_code == 204
    assert (await client.delete(url, headers=alice.headers)).status_code == 204
    assert (await client.get("/me/teams", headers=alice.headers)).json() == []
    assert (await client.get(url, headers=alice.headers)).json()["status"] == "DISBANDED"


async def test_leader_only_actions_and_leader_protection(client, factory, alice, bob, cara):
    t = await factory.team(alice, bob)
    url, h = f"/teams/{t.id}", bob.headers
    for r in [await client.patch(url, headers=h, json={"name": "zzz"}), await client.delete(url, headers=h),
              await client.post(url + "/invites", headers=h, json={"username": "cara"}),
              await client.delete(url + "/members/alice", headers=h)]:
        assert r.status_code == 403
    assert (await client.get(url, headers=h)).json()["pending_invites"] == []
    assert (await client.delete(url + "/membership", headers=alice.headers)).status_code == 409
    assert (await client.delete(url + "/members/alice", headers=alice.headers)).status_code == 409
    assert (await client.delete(url + "/members/cara", headers=alice.headers)).status_code == 404
    assert (await client.delete(url + "/members/BOB", headers=alice.headers)).status_code == 204


async def test_disbanded_team_is_read_only(client, factory, alice, bob, cara):
    t = await factory.team(alice, bob)
    await factory.invite(t, alice, cara)
    await set_(Team, t.id, status=TeamStatus.DISBANDED)
    url, h = f"/teams/{t.id}", alice.headers
    for r in [await client.patch(url, headers=h, json={"name": "zzz"}), await client.delete(url, headers=h),
              await client.post(url + "/invites", headers=h, json={"username": "cara"}),
              await client.delete(url + "/members/bob", headers=h),
              await client.delete(url + "/membership", headers=bob.headers),
              await client.post(f"/me/invites/{t.id}/accept", headers=cara.headers)]:
        assert r.status_code == 409
    assert (await client.get("/me/invites", headers=cara.headers)).json() == []


async def test_decline_and_cancel_invite(client, factory, alice, bob):
    t = await factory.team(alice)
    await factory.invite(t, alice, bob)
    assert (await client.post(f"/me/invites/{t.id}/decline", headers=bob.headers)).status_code == 204
    assert (await client.post(f"/me/invites/{t.id}/decline", headers=bob.headers)).status_code == 404
    await factory.invite(t, alice, bob)
    assert (await client.delete(f"/teams/{t.id}/members/bob", headers=alice.headers)).status_code == 204
    assert (await client.post("/me/invites/999/accept", headers=bob.headers)).status_code == 404


async def test_team_creation_rules(client, factory, alice, dave):
    body = {"name": "Team", "team_username": "taken"}
    unverified = await factory.candidate(verified=False, paid=True)
    for who in (dave, unverified):
        assert (await client.post("/teams", headers=who.headers, json=body)).status_code == 403
    assert (await client.post("/teams", headers=alice.headers, json=body)).status_code == 201
    assert (await client.post("/teams", headers=alice.headers, json=body)).status_code == 409
    for i in range(9):
        await factory.team(alice)
    r = await client.post("/teams", headers=alice.headers, json={"name": "Extra", "team_username": "extra"})
    assert r.status_code == 409 and "at most 10" in r.text


@pytest.mark.parametrize("body", [
    {}, {"name": "a", "team_username": "abc"}, {"name": "x" * 81, "team_username": "abc"},
    {"name": "  a  ", "team_username": "abc"}, {"name": "ok", "team_username": "ab"},
    {"name": "ok", "team_username": "a" * 31}, {"name": "ok", "team_username": "has space"},
])
async def test_team_create_validation(client, alice, body):
    assert (await client.post("/teams", headers=alice.headers, json=body)).status_code == 422


@pytest.mark.parametrize("name", ["", "a", "x" * 81, None])
async def test_rename_validation(client, factory, alice, name):
    t = await factory.team(alice)
    assert (await client.patch(f"/teams/{t.id}", headers=alice.headers, json={"name": name})).status_code == 422


async def test_invite_bad_targets(client, factory, alice):
    t = await factory.team(alice)
    await factory.candidate("blocked", active=False)
    for name, code in (("ghost", 404), ("blocked", 404), ("a", 422), ("bad name", 422), ("alice", 409)):
        r = await client.post(f"/teams/{t.id}/invites", headers=alice.headers, json={"username": name})
        assert r.status_code == code, name


async def test_invite_member_limit_and_rate_limit(client, factory, alice, bob):
    t = await factory.team(alice)
    for _ in range(49):
        await factory.invite(t, alice, await factory.candidate())
    url = f"/teams/{t.id}/invites"
    r = await client.post(url, headers=alice.headers, json={"username": "bob"})
    assert r.status_code == 409 and "limit" in r.text
    for _ in range(29):
        await client.post(url, headers=alice.headers, json={"username": "ghost"})
    assert (await client.post(url, headers=alice.headers, json={"username": "ghost"})).status_code == 429


# ---------- team registration ----------
async def test_team_register_roster_and_withdraw(client, factory, alice, bob, cara):
    t = await factory.team(alice, bob)
    e = await factory.event(team=True)
    el = (await client.get(f"/teams/{t.id}/eligibility", headers=alice.headers)).json()
    assert el[0]["eligible"] and not el[0]["registered"]
    assert (await treg(client, bob, t, e)).status_code == 403
    first = await treg(client, alice, t, e)
    assert first.status_code == 201
    assert (await treg(client, alice, t, e)).status_code == 409
    assert (await client.get(f"/teams/{t.id}/eligibility", headers=bob.headers)).json()[0]["registered"]
    mine = (await client.get("/me/registrations", headers=bob.headers)).json()
    assert mine[0]["team"]["id"] == t.id
    assert (await client.delete(f"/teams/{t.id}", headers=alice.headers)).status_code == 409
    await client.delete(f"/teams/{t.id}/membership", headers=bob.headers)
    out = (await client.get(f"/teams/{t.id}", headers=alice.headers)).json()
    assert out["events"][0]["roster_in_sync"] is False
    assert (await tunreg(client, alice, t, e)).status_code == 204
    assert (await tunreg(client, alice, t, e)).status_code == 404
    assert (await client.get("/me/registrations", headers=bob.headers)).json() == []
    await factory.invite(t, alice, cara)
    await client.post(f"/me/invites/{t.id}/accept", headers=cara.headers)
    assert (await treg(client, alice, t, e)).json()["id"] == first.json()["id"]


@pytest.mark.parametrize("members,size,text", [(1, (2, 3), "at least 2"), (4, (2, 3), "at most 3")])
async def test_team_size_limits(client, factory, members, size, text):
    people = [await factory.candidate(paid=True) for _ in range(members)]
    t = await factory.team(*people)
    r = await treg(client, people[0], t, await factory.event(team=True, size=size))
    assert r.status_code == 409 and text in r.text


async def test_team_ineligibility_reasons(client, factory, alice, dave):
    bad = await factory.candidate("sleepy", verified=False, active=False)
    t = await factory.team(alice, dave, bad)
    e = await factory.event(team=True, size=(1, 5), max_participants=1, deadline=when(seconds=-1))
    other = await factory.team(await factory.candidate(paid=True))
    await factory.register_team(other, e, [alice])
    reasons = " | ".join((await treg(client, alice, t, e)).json()["detail"]["reasons"])
    for text in ("deadline", "dave has not completed payment", "sleepy has a disabled", "has not verified",
                 "alice is already registered", "full"):
        assert text in reasons


async def test_team_register_refusals(client, factory, alice, bob):
    t = await factory.team(alice, bob)
    assert (await treg(client, alice, t, await factory.event(team=True, status=EventStatus.DRAFT))).status_code == 404
    assert (await treg(client, alice, t, await factory.event())).status_code == 409
    assert (await treg(client, alice, t, await factory.event(team=True, status=EventStatus.CLOSED))).status_code == 409
    e = await factory.event(team=True)
    await factory.register_team(t, e, [alice, bob], status=RS.DISQUALIFIED)
    assert (await treg(client, alice, t, e)).status_code == 403
    assert (await tunreg(client, bob, t, e)).status_code == 403
    await set_(Team, t.id, status=TeamStatus.DISBANDED)
    r = await treg(client, alice, t, await factory.event(team=True))
    assert r.status_code == 409 and "disbanded" in r.text


async def test_team_withdraw_closed(client, factory, alice, bob):
    t, e = await factory.team(alice, bob), await factory.event(team=True)
    await factory.register_team(t, e, [alice, bob])
    await set_(Event, e.id, registration_deadline=when(seconds=-1))
    assert (await tunreg(client, alice, t, e)).status_code == 409


async def test_one_person_cannot_enter_twice_even_in_parallel(client, factory, alice, bob, cara):
    t1, t2 = await factory.team(alice, cara), await factory.team(bob, cara)
    e = await factory.event(team=True)
    results = await asyncio.gather(treg(client, alice, t1, e), treg(client, bob, t2, e))
    assert sorted(r.status_code for r in results) == [201, 409]
    assert await scalar(select(func.count()).select_from(Registration)) == 1
