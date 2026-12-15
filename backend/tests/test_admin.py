import csv
import io
from pathlib import Path

import pytest
from sqlalchemy import select

from app.config import settings
from app.models import (EventStatus, Payment, PaymentStatus as PS, RegistrationStatus as RS, StaffRole)
from tests.factories import execute, scalar
from tests.util import PASSWORD

NEW = {"slug": "robo-war", "name": "Robo War", "category": "RoboRealm"}
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 16


# ---------- staff accounts ----------
async def test_staff_login_logout(client, admin):
    r = await client.post("/admin/auth/login", json={"identifier": " ADMIN ", "password": PASSWORD})
    assert r.status_code == 200 and r.json()["staff"]["role"] == "SUPERADMIN"
    h = {"authorization": f"Bearer {r.json()['token']}"}
    assert (await client.get("/admin/me", headers=h)).json()["username"] == "admin"
    assert (await client.post("/admin/auth/logout", headers=h)).status_code == 204
    assert (await client.get("/admin/me", headers=h)).status_code == 401
    assert (await client.post("/admin/auth/logout")).status_code == 204


async def test_staff_login_failures_and_lockout(client, admin, factory):
    await factory.staff(StaffRole.VIEWER, "gone", active=False)
    for who, pw in (("ghost", PASSWORD), ("gone", PASSWORD), ("admin", "no")):
        r = await client.post("/admin/auth/login", json={"identifier": who, "password": pw})
        assert r.status_code == 401
    for _ in range(4):
        await client.post("/admin/auth/login", json={"identifier": "admin", "password": "no"})
    r = await client.post("/admin/auth/login", json={"identifier": "admin", "password": PASSWORD})
    assert r.status_code == 429
    for i in range(20):
        await client.post("/admin/auth/login", json={"identifier": f"g{i}", "password": "no"})
    r = await client.post("/admin/auth/login", json={"identifier": "other", "password": "no"})
    assert r.status_code == 429


async def test_staff_crud(client, admin):
    h = admin.headers
    body = {"username": " NewOne ", "role": "VIEWER", "password": "p"}
    r = await client.post("/admin/staff", headers=h, json=body)
    assert r.status_code == 201 and r.json()["username"] == "newone"
    assert (await client.post("/admin/staff", headers=h, json=body)).status_code == 409
    assert len((await client.get("/admin/staff", headers=h)).json()) == 2
    url = f"/admin/staff/{r.json()['id']}"
    tok = (await client.post("/admin/auth/login", json={"identifier": "newone", "password": "p"})).json()["token"]
    mine = {"authorization": f"Bearer {tok}"}
    assert (await client.patch(url, headers=h, json={"password": "q"})).status_code == 200
    assert (await client.get("/admin/me", headers=mine)).status_code == 401
    assert (await client.patch(url, headers=h, json={"role": "VOLUNTEER", "is_active": False})).status_code == 200
    r = await client.post("/admin/auth/login", json={"identifier": "newone", "password": "q"})
    assert r.status_code == 401
    assert (await client.patch("/admin/staff/999", headers=h, json={})).status_code == 404


@pytest.mark.parametrize("patch", [{"role": "VIEWER"}, {"is_active": False}])
async def test_cannot_demote_self(client, admin, patch):
    assert (await client.patch(f"/admin/staff/{admin.id}", headers=admin.headers, json=patch)).status_code == 409


@pytest.mark.parametrize("body", [{}, {"username": "ab", "role": "VIEWER", "password": "p"},
                                  {"username": "abc", "role": "GOD", "password": "p"},
                                  {"username": "abc", "role": "VIEWER", "password": ""},
                                  {"username": "abc", "role": "VIEWER", "password": "p" * 129}])
async def test_staff_validation(client, admin, body):
    assert (await client.post("/admin/staff", headers=admin.headers, json=body)).status_code == 422


async def test_change_password(client, admin):
    other = (await client.post("/admin/auth/login", json={"identifier": "admin", "password": PASSWORD})).json()["token"]
    url, h = "/admin/me/password", admin.headers
    r = await client.post(url, headers=h, json={"current_password": "no", "new_password": "n"})
    assert r.status_code == 403
    r = await client.post(url, headers=h, json={"current_password": PASSWORD, "new_password": "n"})
    assert r.status_code == 200
    assert (await client.get("/admin/me", headers=h)).status_code == 200
    assert (await client.get("/admin/me", headers={"authorization": f"Bearer {other}"})).status_code == 401


# ---------- events ----------
async def test_create_and_read_event(client, admin, coord):
    body = {**NEW, "coordinator_ids": [coord.id, coord.id]}
    r = await client.post("/admin/events", headers=admin.headers, json=body)
    assert r.status_code == 201 and r.json()["coordinator_ids"] == [coord.id] and r.json()["status"] == "DRAFT"
    assert (await client.post("/admin/events", headers=admin.headers, json=body)).status_code == 409
    assert (await client.get(f"/admin/events/{r.json()['id']}", headers=coord.headers)).status_code == 200
    assert (await client.get("/admin/events/999", headers=admin.headers)).status_code == 404
    assert len((await client.get("/admin/events", headers=coord.headers)).json()) == 1


@pytest.mark.parametrize("patch", [
    {"slug": "Bad Slug"}, {"slug": "ab"}, {"name": "a"}, {"category": "X"}, {"category": "   "},
    {"category": "c" * 61}, {"status": "NOPE"}, {"coordinator_ids": [999]},
])
async def test_create_event_validation(client, admin, patch):
    r = await client.post("/admin/events", headers=admin.headers, json={**NEW, **patch})
    assert r.status_code == 422, r.text


async def test_update_event(client, admin, factory, alice):
    e = await factory.event()
    url, h = f"/admin/events/{e.id}", admin.headers
    r = await client.patch(url, headers=h, json={"name": "Renamed", "rulebook_url": "https://x.org/a"})
    assert r.json()["name"] == "Renamed"
    assert (await client.patch(url, headers=h, json={"rulebook_url": None})).json()["rulebook_url"] is None
    for field in ("name", "category", "venue", "is_team_event", "status", "description"):
        assert (await client.patch(url, headers=h, json={field: None})).status_code == 422, field
    for bad in ({"venue": ""}, {"prize_pool": -1}, {"rulebook_url": "javascript:alert(1)"}, {"max_participants": 0},
                {"is_team_event": True}, {"is_team_event": True, "team_size_min": 3, "team_size_max": 2},
                {"team_size_min": 2}):
        assert (await client.patch(url, headers=h, json=bad)).status_code == 422, bad
    assert (await client.patch(url, headers=h, json={"prize_pool": 50000})).json()["prize_pool"] == 50000
    team = {"is_team_event": True, "team_size_min": 1, "team_size_max": 2}
    assert (await client.patch(url, headers=h, json=team)).status_code == 200
    await factory.register(alice, e)
    r = await client.patch(url, headers=h, json={"is_team_event": False})
    assert r.status_code == 409
    assert (await client.patch(url, headers=h, json={"max_participants": 1})).json()["spots_left"] == 0


async def test_coordinators(client, admin, coord, factory):
    e = await factory.event()
    url, h = f"/admin/events/{e.id}", admin.headers
    r = await client.put(url + "/coordinators", headers=h, json={"staff_ids": [coord.id]})
    assert r.json()["coordinator_ids"] == [coord.id]
    assert (await client.put(url + "/coordinators", headers=h, json={"staff_ids": [admin.id]})).status_code == 422
    # a coordinator demoted to another role is detached
    await client.patch(f"/admin/staff/{coord.id}", headers=h, json={"role": "VIEWER"})
    assert (await client.get(url, headers=h)).json()["coordinator_ids"] == []


@pytest.mark.parametrize("patch", [{"name": "Mine"}, {"category": "Verve"}, {"status": "OPEN"}])
async def test_only_superadmin_changes_basics(client, coord, factory, patch):
    e = await factory.event(coordinators=[coord.id])
    r = await client.patch(f"/admin/events/{e.id}", headers=coord.headers, json=patch)
    assert r.status_code == 403


async def test_categories_suggested_and_custom(client, admin):
    async def make(slug, category):
        r = await client.post("/admin/events", headers=admin.headers,
                              json={"slug": slug, "name": slug, "category": category})
        assert r.status_code == 201, r.text
        return r.json()["category"]

    assert await make("aaa", "  roborealm ") == "RoboRealm"
    assert await make("bbb", "Gaming  Zone") == "Gaming Zone"
    assert await make("ccc", "gaming zone") == "Gaming Zone"


async def test_event_is_hidden_until_it_has_a_banner(client, coord, factory, alice):
    e = await factory.event(banner=None, coordinators=[coord.id])
    assert (await client.get(f"/events/{e.slug}")).status_code == 404
    assert (await client.get("/events")).json() == []
    assert (await client.post(f"/events/{e.id}/registration", headers=alice.headers)).status_code == 404

    url = f"/admin/events/{e.id}/banner"
    for name, data in (("a.pdf", PNG), ("a.png", b"not an image"), ("a.webp", PNG)):
        r = await client.put(url, headers=coord.headers, files={"file": (name, data)})
        assert r.status_code == 415, name
    first = (await client.put(url, headers=coord.headers, files={"file": ("a.png", PNG)})).json()["banner_url"]
    assert (await client.get(f"/events/{e.slug}")).json()["banner_url"] == first
    assert [x["banner_url"] for x in (await client.get("/events")).json()] == [first]

    old = Path(settings.upload_dir) / str(e.id) / first.rsplit("/", 1)[1]
    assert old.exists()
    second = (await client.put(url, headers=coord.headers, files={"file": ("b.png", PNG)})).json()["banner_url"]
    assert second != first and not old.exists()


async def test_volunteer_only_does_check_in(client, desk, factory, alice):
    e = await factory.event()
    draft = await factory.event(status=EventStatus.DRAFT)
    reg = await factory.register(alice, e)
    h, url = desk.headers, f"/admin/events/{e.id}"
    assert [x["id"] for x in (await client.get("/admin/events", headers=h)).json()] == [e.id]
    assert (await client.get(f"/admin/events/{draft.id}/registrations", headers=h)).status_code == 403
    assert (await client.get(f"{url}/registrations", headers=h)).status_code == 200
    assert (await client.post(f"{url}/check-in", headers=h, json={"registration_id": reg})).json()["checked_in"]
    for path in (url, f"{url}/registrations.csv", f"{url}/results", "/admin/candidates", "/admin/accommodation",
                 "/admin/sponsors"):
        assert (await client.get(path, headers=h)).status_code == 403, path


async def test_coordinator_fills_in_own_name(client, coord, factory):
    mine = await factory.event(coordinators=[coord.id])
    theirs = await factory.event()
    h = coord.headers
    r = await client.patch(f"/admin/events/{mine.id}", headers=h, json={"coordinator_name": "  Priya   Sharma "})
    assert r.status_code == 200 and r.json()["coordinator_name"] == "Priya Sharma"
    assert (await client.get(f"/events/{mine.slug}")).json()["coordinator_name"] == "Priya Sharma"  # public page
    assert (await client.patch(f"/admin/events/{theirs.id}", headers=h, json={"coordinator_name": "X"})).status_code == 403
    assert (await client.patch(f"/admin/events/{mine.id}", headers=h, json={"coordinator_name": "a" * 121})).status_code == 422
    r = await client.patch(f"/admin/events/{mine.id}", headers=h, json={"coordinator_name": "  "})  # blank clears it
    assert r.json()["coordinator_name"] is None


async def test_coordinator_is_limited_to_own_events(client, coord, factory):
    mine = await factory.event(coordinators=[coord.id])
    theirs = await factory.event()
    h = coord.headers
    for path in ("", "/registrations", "/registrations.csv", "/results"):
        assert (await client.get(f"/admin/events/{mine.id}{path}", headers=h)).status_code == 200
        assert (await client.get(f"/admin/events/{theirs.id}{path}", headers=h)).status_code == 403
    assert (await client.patch(f"/admin/events/{mine.id}", headers=h, json={"venue": "New"})).status_code == 200
    assert (await client.put(f"/admin/events/{theirs.id}/results", headers=h,
                             json={"entries": [{"registration_id": 1}]})).status_code == 403
    assert (await client.post(f"/admin/events/{theirs.id}/check-in", headers=h,
                              json={"registration_id": 1})).status_code == 403
    assert (await client.post(f"/admin/events/{mine.id}/check-in", headers=h,
                              json={"registration_id": 1})).status_code == 404


async def test_registrations_list_and_csv(client, admin, factory, alice, bob):
    solo, grp = await factory.event(), await factory.event(team=True)
    evil = await factory.candidate("evil", college="=HYPERLINK(1)", phone="+911234567")
    await factory.register(evil, solo)
    await factory.register(alice, solo, status=RS.WITHDRAWN)
    t = await factory.team(alice, bob)
    await factory.register_team(t, grp, [alice, bob])
    h = admin.headers
    assert len((await client.get(f"/admin/events/{solo.id}/registrations", headers=h)).json()) == 2
    only = await client.get(f"/admin/events/{solo.id}/registrations?status=ACTIVE", headers=h)
    assert [x["candidate"]["username"] for x in only.json()] == ["evil"]
    g = (await client.get(f"/admin/events/{grp.id}/registrations", headers=h)).json()
    assert [m["username"] for m in g[0]["team"]["members"]] == ["alice", "bob"]
    r = await client.get(f"/admin/events/{solo.id}/registrations.csv?status=ACTIVE", headers=h)
    assert r.headers["content-type"].startswith("text/csv") and solo.slug in r.headers["content-disposition"]
    row = list(csv.DictReader(io.StringIO(r.text)))[0]
    assert (row["college"], row["phone"]) == ("'=HYPERLINK(1)", "'+911234567")
    r = await client.get(f"/admin/events/{grp.id}/registrations.csv", headers=h)
    assert [x["is_team_leader"] for x in csv.DictReader(io.StringIO(r.text))] == ["True", "False"]


# ---------- materials ----------
PDF = b"%PDF-1.4 test"


async def upload(client, who, e, name="a.pdf", data=PDF, **form):
    return await client.post(f"/admin/events/{e.id}/materials", headers=who.headers,
                             data={"title": "Doc", **form}, files={"file": (name, data)})


async def test_materials_rulebook_replace_and_delete(client, admin, factory):
    from pathlib import Path
    from app.config import settings
    e = await factory.event()
    files = lambda: list(Path(settings.upload_dir, str(e.id)).glob("*"))
    a = await upload(client, admin, e, kind="RULEBOOK")
    assert a.status_code == 201
    assert (await client.get(f"/events/{e.slug}")).json()["rulebook_url"] == a.json()["url"]
    b = await upload(client, admin, e, kind="RULEBOOK")
    assert len(files()) == 1 and len((await client.get(f"/events/{e.slug}")).json()["materials"]) == 1
    url = f"/admin/events/{e.id}/materials/{b.json()['id']}"
    assert (await client.delete(url, headers=admin.headers)).status_code == 204
    assert not files() and (await client.get(f"/events/{e.slug}")).json()["rulebook_url"] is None
    assert (await client.delete(url, headers=admin.headers)).status_code == 404


@pytest.mark.parametrize("name,data,form,code", [
    ("a.html", b"<x>", {}, 415), ("noext", b"x", {}, 415), ("a.pdf", b"MZ", {}, 415),
    ("a.txt", b"\xff\xfe", {}, 415), ("a.txt", b"", {}, 422), ("a.txt", b"x", {"kind": "RULEBOOK"}, 422),
    ("a.txt", b"x", {"title": ""}, 422), ("a.txt", b"x", {"title": "t" * 121}, 422),
    ("a.txt", b"x", {"kind": "BAD"}, 422), ("a.txt", b"x" * (1024 * 1024 + 1), {}, 413),
    ("a.txt", b"x" * (1024 * 1024), {}, 201), ("A.PNG", b"\x89PNG..", {}, 201), ("a.jpg", b"\xff\xd8\xff", {}, 201),
    ("a.docx", b"PK\x03\x04", {}, 201), ("../../x.txt", b"x", {}, 201),
])
async def test_upload_rules(client, admin, factory, name, data, form, code):
    r = await upload(client, admin, await factory.event(), name, data, **form)
    assert r.status_code == code, r.text
    if code == 201:
        assert ".." not in r.json()["url"]


async def test_upload_limit_and_cleanup_on_failure(client, admin, factory, monkeypatch):
    from pathlib import Path
    from app.config import settings
    from app.routers import admin_materials
    e = await factory.event()
    monkeypatch.setattr(admin_materials, "MAX_PER_EVENT", 1)
    assert (await upload(client, admin, e)).status_code == 201
    assert (await upload(client, admin, e)).status_code == 409

    def boom(*a, **k):
        raise RuntimeError("db failed")

    monkeypatch.setattr(admin_materials, "MAX_PER_EVENT", 5)
    monkeypatch.setattr(admin_materials, "audit", boom)
    assert (await upload(client, admin, e)).status_code == 500
    assert len(list(Path(settings.upload_dir, str(e.id)).glob("*"))) == 1


# ---------- check-in ----------
async def test_check_in_individual_and_undo(client, desk, factory, alice):
    e = await factory.event()
    rid = await factory.register(alice, e)
    oid = (await client.get("/me", headers=alice.headers)).json()["ojass_id"]
    url, h = f"/admin/events/{e.id}/check-in", desk.headers
    a = await client.post(url, headers=h, json={"ojass_id": f"  {oid.lower()} "})
    assert a.json()["checked_in"] and not a.json()["already_checked_in"]
    b = await client.post(url, headers=h, json={"registration_id": rid})
    assert b.json()["already_checked_in"] and b.json()["scanned"]["username"] == "alice"
    undo = f"/admin/events/{e.id}/registrations/{rid}/check-in"
    for _ in range(2):
        assert (await client.delete(undo, headers=h)).json()["checked_in"] is False
    assert (await client.delete(f"/admin/events/{e.id}/registrations/999/check-in", headers=h)).status_code == 404


async def test_check_in_team_and_errors(client, desk, factory, alice, bob, cara):
    e = await factory.event(team=True)
    t = await factory.team(alice, bob)
    await factory.register_team(t, e, [alice, bob])
    url, h = f"/admin/events/{e.id}/check-in", desk.headers
    oid = (await client.get("/me", headers=bob.headers)).json()["ojass_id"]
    r = await client.post(url, headers=h, json={"ojass_id": oid})
    assert r.json()["team"]["leader_username"] == "alice" and r.json()["scanned"]["username"] == "bob"
    other = (await client.get("/me", headers=cara.headers)).json()["ojass_id"]
    for body, code in (({"ojass_id": other}, 404), ({"ojass_id": "OJASS999"}, 404), ({}, 422),
                       ({"ojass_id": oid, "registration_id": 1}, 422), ({"ojass_id": "ab"}, 422)):
        assert (await client.post(url, headers=h, json=body)).status_code == code, body
    for status in (EventStatus.DRAFT, EventStatus.CANCELLED):
        x = await factory.event(status=status)
        r = await client.post(f"/admin/events/{x.id}/check-in", headers=h, json={"registration_id": 1})
        assert r.status_code == 409
    r = await client.post("/admin/events/999/check-in", headers=h, json={"registration_id": 1})
    assert r.status_code == 404


# ---------- results ----------

async def test_results_publish_and_correct(client, admin, factory, alice, bob, cara):
    e = await factory.event()
    ids = [await factory.register(x, e) for x in (alice, bob, cara)]
    url, h = f"/admin/events/{e.id}/results", admin.headers
    assert (await client.post(url + "/publish", headers=h)).status_code == 409
    assert (await client.get(f"/events/{e.slug}/results")).status_code == 404

    async def save(*pos):
        entries = [{"registration_id": i, "position": p} for i, p in zip(ids, pos)]
        assert (await client.put(url, headers=h, json={"entries": entries})).status_code == 200
        return await client.post(url + "/publish", headers=h)

    assert (await save(1, 1, 3)).status_code == 200
    assert (await client.get(f"/events/{e.slug}/results")).status_code == 200
    await client.post(url + "/publish", headers=h)  # idempotent
    await save(2, None, 1)
    pub = (await client.get(f"/events/{e.slug}/results")).json()
    assert [(x["position"], x["name"]) for x in pub] == [(1, "Cara"), (2, "Alice")]
    assert all("points" not in x for x in pub)


async def test_team_results(client, admin, factory, alice, bob):
    e = await factory.event(team=True)
    t = await factory.team(alice, bob)
    rid = await factory.register_team(t, e, [alice, bob])
    url, h = f"/admin/events/{e.id}/results", admin.headers
    r = await client.put(url, headers=h, json={"entries": [{"registration_id": rid, "position": 1}]})
    assert r.json()["rows"][0]["members"] == ["alice", "bob"]
    await client.post(url + "/publish", headers=h)
    pub = (await client.get(f"/events/{e.slug}/results")).json()
    assert len(pub[0]["members"]) == 2 and pub[0]["college"] is None


@pytest.mark.parametrize("entries", [[], [{"registration_id": 1}] * 2, [{"registration_id": 1, "position": 0}],
                                     [{"registration_id": 1, "position": 1001}], [{"registration_id": 999}]])
async def test_results_validation(client, admin, factory, entries):
    e = await factory.event()
    r = await client.put(f"/admin/events/{e.id}/results", headers=admin.headers, json={"entries": entries})
    assert r.status_code == 422


# ---------- candidates, stats, audit ----------
async def test_candidate_search_detail_block(client, admin, factory, alice, bob):
    await factory.candidate("pct_100%", is_nitjsr=True, verified=False)
    h = admin.headers

    async def names(qs):
        return {c["username"] for c in (await client.get(f"/admin/candidates?{qs}", headers=h)).json()}

    assert await names("q=ALICE") == {"alice"}
    assert await names("q=%25") == {"pct_100%"}
    assert await names("is_nitjsr=true") == {"pct_100%"}
    assert await names("paid=true") == {"alice", "bob"}
    assert await names("paid=false") == await names("verified=false") == {"pct_100%"}
    assert await names("limit=1&offset=2") == {"alice"}
    e, g = await factory.event(), await factory.event(team=True)
    await factory.register(alice, e)
    await factory.register_team(await factory.team(alice, bob), g, [alice, bob])
    d = (await client.get(f"/admin/candidates/{alice.id}", headers=h)).json()
    assert len(d["payments"]) == 1 and len(d["registrations"]) == 2
    url = f"/admin/candidates/{alice.id}"
    assert (await client.patch(url, headers=admin.headers, json={"is_active": False})).status_code == 200
    assert (await client.get("/me", headers=alice.headers)).status_code == 401
    assert (await client.patch(url, headers=admin.headers, json={"is_active": True})).json()["is_active"]
    for r in [await client.get("/admin/candidates/999", headers=h),
              await client.patch("/admin/candidates/999", headers=admin.headers, json={"is_active": True})]:
        assert r.status_code == 404


@pytest.mark.parametrize("path", ["candidates?limit=201", "candidates?offset=-1", "candidates?q=" + "a" * 101,
                                  "audit-log?limit=0", "audit-log?actor_id=x", "payments?limit=201",
                                  "payments?status=X", "accommodation?limit=0", "events?limit=201"])
async def test_admin_bad_queries(client, admin, path):
    assert (await client.get(f"/admin/{path}", headers=admin.headers)).status_code == 422


async def test_stats_and_audit_log(client, admin, factory, alice, nit, dave):
    e = await factory.event()
    await factory.register(alice, e)
    s = (await client.get("/admin/stats", headers=admin.headers)).json()
    assert (s["candidates_total"], s["candidates_paid"], s["candidates_paid_nitjsr"], s["candidates_paid_others"],
            s["revenue_paise"], s["events"][0]["registered"]) == (3, 2, 1, 1, 80000, 1)
    await client.patch(f"/admin/candidates/{dave.id}", headers=admin.headers, json={"is_active": False})
    q = f"entity=candidate&action=candidate.blocked&actor_id={admin.id}&entity_id={dave.id}"
    log = (await client.get(f"/admin/audit-log?{q}", headers=admin.headers)).json()
    assert len(log) == 1 and log[0]["actor_username"] == "admin"


# ---------- payments ----------
async def test_payment_list_and_refund(client, admin, gateway, factory, alice):
    await execute(Payment.__table__.insert().values(
        candidate_id=alice.id, gateway_order_id="o_dup", gateway_payment_id="pay_dup", amount=50000,
        status=PS.PENDING, failure_reason="duplicate_payment_needs_refund"))
    h = admin.headers

    async def count(qs):
        return len((await client.get(f"/admin/payments?{qs}", headers=h)).json())

    assert [await count(q) for q in ("", "flagged=true", "status=SUCCESS", f"candidate_id={alice.id}")] == [2, 1, 1, 2]
    dup = await scalar(select(Payment.id).where(Payment.gateway_order_id == "o_dup"))
    good = await scalar(select(Payment.id).where(Payment.status == PS.SUCCESS))
    assert (await client.post(f"/admin/payments/{good}/refund", headers=h)).status_code == 409
    assert (await client.post("/admin/payments/999/refund", headers=h)).status_code == 404
    gateway.fail = True
    assert (await client.post(f"/admin/payments/{dup}/refund", headers=h)).status_code == 502
    gateway.fail = False
    r = await client.post(f"/admin/payments/{dup}/refund", headers=h)
    assert r.json()["status"] == "REFUNDED" and gateway.refunds == ["pay_dup"]
    assert (await client.post(f"/admin/payments/{dup}/refund", headers=h)).status_code == 409


# ---------- sponsors ----------
PNG = b"\x89PNG\r\n\x1a\n0000"


async def test_sponsors(client, admin, viewer):
    from pathlib import Path
    from app.config import settings
    h = admin.headers
    mk = lambda **k: client.post("/admin/sponsors", headers=h, json={"name": "Acme", "tier": "GOLD", **k})
    a = (await mk(website_url="https://acme.test")).json()
    await mk(name="Top", tier="TITLE")
    await mk(name="Hidden", is_visible=False)
    assert [s["name"] for s in (await client.get("/sponsors")).json()] == ["Top", "Acme"]
    assert len((await client.get("/admin/sponsors", headers=viewer.headers)).json()) == 3
    url = f"/admin/sponsors/{a['id']}"
    r = await client.patch(url, headers=h, json={"website_url": None, "name": " New ", "display_order": 5})
    assert (r.json()["website_url"], r.json()["name"], r.json()["display_order"]) == (None, "New", 5)
    logos = lambda: list(Path(settings.upload_dir, "sponsors").glob("*"))
    for data, ext in ((PNG, ".png"), (b"\xff\xd8\xff0", ".jpg"), (b"RIFF0000WEBPxx", ".webp"),
                      (PNG + b"0" * (2 * 1024 * 1024), ".png")):  # 2 MB is fine now: the limit is 3 MB
        r = await client.post(url + "/logo", headers=h, files={"file": ("x.exe", data)})
        assert r.json()["logo_url"].endswith(ext) and len(logos()) == 1
    for data, code in ((b"<svg/>", 422), (b"", 422), (PNG + b"0" * (3 * 1024 * 1024), 413)):
        assert (await client.post(url + "/logo", headers=h, files={"file": ("a.png", data)})).status_code == code
    assert (await client.delete(url, headers=h)).status_code == 204 and not logos()
    assert (await client.delete(url, headers=h)).status_code == 404


@pytest.mark.parametrize("body", [{}, {"name": "a", "tier": "GOLD"}, {"name": "ab", "tier": "X"},
                                  {"name": "ab", "tier": "GOLD", "display_order": -1},
                                  {"name": "ab", "tier": "GOLD", "display_order": 10001},
                                  {"name": "ab", "tier": "GOLD", "website_url": "ftp://x"}])
async def test_sponsor_validation(client, admin, body):
    assert (await client.post("/admin/sponsors", headers=admin.headers, json=body)).status_code == 422


# ---------- accommodation ----------
async def test_accommodation_flow(client, admin, alice, bob, dave, nit):
    assert (await client.get("/me/accommodation", headers=nit.headers)).status_code == 403
    assert (await client.get("/me/accommodation", headers=dave.headers)).status_code == 403
    mine = (await client.get("/me/accommodation", headers=alice.headers)).json()
    assert not mine["allotted"] and mine["qr_payload"].endswith("/stay/" + mine["qr_token"])
    url, h = f"/admin/candidates/{alice.id}/accommodation", admin.headers
    r = await client.put(url, headers=h, json={"hostel": "  H   1 ", "room_number": "12"})
    assert r.json()["hostel"] == "H 1" and r.json()["allotted"]
    scan = await client.get(f"/accommodation/scan/{mine['qr_token']}")
    assert scan.json()["room_number"] == "12" and "phone" not in scan.json()

    async def names(qs):
        return [x["username"] for x in (await client.get(f"/admin/accommodation?{qs}", headers=h)).json()]

    assert await names("") == ["alice", "bob"]
    assert await names("assigned=true&hostel=H 1&q=ali") == ["alice"]
    assert await names("assigned=false") == ["bob"]
    assert (await client.delete(url, headers=h)).status_code == 204
    assert (await client.delete(url, headers=h)).status_code == 404
    again = (await client.get("/me/accommodation", headers=alice.headers)).json()
    assert again["qr_token"] == mine["qr_token"] and not again["allotted"]
    assert (await client.put(f"/admin/candidates/{bob.id}/accommodation", headers=h,
                             json={"hostel": "H", "room_number": "1"})).status_code == 200  # no pass opened yet
    for cid, code in ((999, 404), (nit.id, 422), (dave.id, 409)):
        r = await client.put(f"/admin/candidates/{cid}/accommodation", headers=h,
                             json={"hostel": "H", "room_number": "1"})
        assert r.status_code == code
    assert (await client.get("/accommodation/scan/nope")).status_code == 404


@pytest.mark.parametrize("body", [{}, {"hostel": "   ", "room_number": "1"}, {"hostel": "h" * 61, "room_number": "1"},
                                  {"hostel": "h", "room_number": "r" * 21},
                                  {"hostel": "h", "room_number": "1", "notes": "n" * 201}])
async def test_room_validation(client, admin, alice, body):
    url = f"/admin/candidates/{alice.id}/accommodation"
    assert (await client.put(url, headers=admin.headers, json=body)).status_code == 422
