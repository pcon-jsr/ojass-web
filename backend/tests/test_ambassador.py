"""Campus ambassadors: referral codes at signup, the ambassador's own view, and staff management."""
import pytest
from sqlalchemy import select, update

from app.config import settings
from app.models import Ambassador, AuditLog, Candidate, Payment, PaymentStatus, Referral, StaffRole
from tests.factories import execute, scalar, scalars
from tests.util import PASSWORD, when

FORM = dict(name="New Person", username="newperson", password="password123", gender="F", college="ABC College")
CODE = "OJ27-TEST01"


async def start(client, outbox, email="new@gmail.com", **extra):
    r = await client.post("/auth/signup/start", json={"email": email, **extra})
    assert r.status_code == 200
    return outbox[-1]


@pytest.fixture
async def amb(factory):
    """An ambassador account (also a normal paid participant) and its ambassador id."""
    who = await factory.candidate("ankit", paid=True)
    return who, await factory.ambassador(who, CODE)


# ---------- signup with a code ----------
async def test_signup_with_code_creates_a_referral(client, outbox, amb):
    who, amb_id = amb
    mail = await start(client, outbox, referral_code=CODE)
    assert f"&ref={CODE}" in mail.body  # carried in the link, so it survives another device
    r = await client.post("/auth/signup/complete", json={**FORM, "token": mail.token, "referral_code": CODE.lower()})
    assert r.status_code == 201
    refs = await scalars(select(Referral))
    assert [(x.ambassador_id, x.candidate_id) for x in refs] == [(amb_id, r.json()["candidate"]["id"])]


@pytest.mark.parametrize("sent", ["a b&c", "x", "<script>", "x" * 30, "   "])
async def test_start_drops_codes_that_are_not_plain(client, outbox, sent):
    mail = await start(client, outbox, referral_code=sent)
    assert "ref=" not in mail.body


async def test_start_lowercase_code_is_normalised(client, outbox):
    mail = await start(client, outbox, referral_code=" oj27-abcd ")
    assert "&ref=OJ27-ABCD" in mail.body


async def test_signup_without_code_makes_no_referral(client, outbox, amb):
    mail = await start(client, outbox)
    assert (await client.post("/auth/signup/complete", json={**FORM, "token": mail.token})).status_code == 201
    assert await scalars(select(Referral)) == []


@pytest.mark.parametrize("active", [False, None])  # None: the code does not exist at all
async def test_bad_code_is_rejected_and_keeps_the_link(client, outbox, factory, active):
    if active is False:
        who = await factory.candidate("off", paid=True)
        await factory.ambassador(who, "OJ27-OFFOFF", active=False)
    mail = await start(client, outbox)
    code = "OJ27-OFFOFF" if active is False else "OJ27-NOPE99"
    r = await client.post("/auth/signup/complete", json={**FORM, "token": mail.token, "referral_code": code})
    assert r.status_code == 422 and "referral code" in r.json()["detail"]
    assert await scalar(select(Candidate.id).where(Candidate.username == "newperson")) is None
    # the person fixes the mistake with the same link
    assert (await client.post("/auth/signup/complete", json={**FORM, "token": mail.token})).status_code == 201
    assert await scalars(select(Referral)) == []


# ---------- the ambassador's own view ----------
async def test_same_login_as_the_main_site(client, amb):
    who, _ = amb
    r = await client.post("/auth/login", json={"identifier": who.email, "password": PASSWORD})
    h = {"authorization": f"Bearer {r.json()['token']}"}
    me = (await client.get("/ambassador/me", headers=h)).json()
    assert me["referral_code"] == CODE and me["name"] == "Ankit"
    assert me["share_url"] == f"http://frontend.test/signup?ref={CODE}"
    assert me["stats"] == {"total": 0, "paid": 0, "unpaid": 0, "earnings_paise": 0}


async def test_only_ambassadors_get_in(client, alice, factory):
    assert (await client.get("/ambassador/me")).status_code == 401
    assert (await client.get("/ambassador/referrals")).status_code == 401
    r = await client.get("/ambassador/me", headers=alice.headers)
    assert r.status_code == 403 and "not an OJASS campus ambassador" in r.json()["detail"]
    staff = await factory.staff()
    assert (await client.get("/ambassador/me", headers=staff.headers)).status_code == 401  # staff token is not a candidate's


async def test_switched_off_ambassador_is_locked_out(client, factory):
    who = await factory.candidate("off", paid=True)
    await factory.ambassador(who, "OJ27-OFFOFF", active=False)
    for path in ("/ambassador/me", "/ambassador/referrals"):
        r = await client.get(path, headers=who.headers)
        assert r.status_code == 403 and "switched off" in r.json()["detail"]


async def test_stats_and_earnings(client, factory, amb):
    who, amb_id = amb
    paid1, paid2 = await factory.candidate("p1", paid=True), await factory.candidate("p2", paid=True)
    unpaid = await factory.candidate("u1")
    for c in (paid1, paid2, unpaid):
        await factory.refer(amb_id, c)
    stats = (await client.get("/ambassador/me", headers=who.headers)).json()["stats"]
    assert stats == {"total": 3, "paid": 2, "unpaid": 1, "earnings_paise": 2 * settings.ambassador_commission_paise}
    # a custom rate replaces the default
    await execute(update(Ambassador).values(commission_paise=7000))
    me = (await client.get("/ambassador/me", headers=who.headers)).json()
    assert (me["rate_paise"], me["stats"]["earnings_paise"]) == (7000, 14000)


async def test_refunded_and_deleted_referrals_do_not_count(client, factory, amb):
    who, amb_id = amb
    refunded = await factory.candidate("refunded", paid=True)
    gone = await factory.candidate("gone", paid=True)
    ok = await factory.candidate("ok", paid=True)
    for c in (refunded, gone, ok):
        await factory.refer(amb_id, c)
    await execute(update(Payment).where(Payment.candidate_id == refunded.id).values(status=PaymentStatus.REFUNDED))
    await execute(update(Candidate).where(Candidate.id == gone.id).values(deleted_at=when()))
    me = (await client.get("/ambassador/me", headers=who.headers)).json()
    assert me["stats"]["total"] == 2 and me["stats"]["paid"] == 1 and me["stats"]["unpaid"] == 1
    page = (await client.get("/ambassador/referrals", headers=who.headers)).json()
    assert page["total"] == 2 and sorted(i["name"] for i in page["items"]) == ["Ok", "Refunded"]


async def test_referral_list_filters_search_and_paging(client, factory, amb):
    who, amb_id = amb
    people = [await factory.candidate(f"person{i}", paid=i % 2 == 0, college=f"College {i}") for i in range(5)]
    for p in people:
        await factory.refer(amb_id, p)
    h = who.headers
    allp = (await client.get("/ambassador/referrals", headers=h)).json()
    assert allp["total"] == 5 and [i["name"] for i in allp["items"]][0] == "Person4"  # newest first
    paid = (await client.get("/ambassador/referrals?status=paid", headers=h)).json()
    assert paid["total"] == 3 and all(i["paid"] and i["paid_at"] for i in paid["items"])
    unpaid = (await client.get("/ambassador/referrals?status=unpaid", headers=h)).json()
    assert unpaid["total"] == 2 and not any(i["paid"] or i["paid_at"] for i in unpaid["items"])
    found = (await client.get("/ambassador/referrals?q=college 3", headers=h)).json()
    assert [i["name"] for i in found["items"]] == ["Person3"]
    page2 = (await client.get("/ambassador/referrals?limit=2&offset=2", headers=h)).json()
    assert page2["total"] == 5 and [i["name"] for i in page2["items"]] == ["Person2", "Person1"]
    assert (await client.get("/ambassador/referrals?status=bogus", headers=h)).status_code == 422
    assert (await client.get("/ambassador/referrals?limit=101", headers=h)).status_code == 422


async def test_ambassador_sees_no_contact_details_and_no_one_elses_referrals(client, factory, amb):
    who, amb_id = amb
    other = await factory.candidate("other", paid=True)
    other_amb = await factory.ambassador(other, "OJ27-OTHER1")
    mine = await factory.candidate("the_one", paid=True, phone="9876543210")
    theirs = await factory.candidate("theirs", paid=True)
    await factory.refer(amb_id, mine)
    await factory.refer(other_amb, theirs)
    page = (await client.get("/ambassador/referrals", headers=who.headers)).json()
    assert [i["name"] for i in page["items"]] == ["The One"]  # not "Theirs"
    assert set(page["items"][0]) == {"name", "college", "joined_at", "paid", "paid_at"}
    # the search only looks at name and college: an ambassador cannot probe usernames
    assert (await client.get("/ambassador/referrals?q=the_one", headers=who.headers)).json()["total"] == 0


async def test_search_text_is_literal(client, factory, amb):
    who, amb_id = amb
    await factory.refer(amb_id, await factory.candidate("pct", college="100% Tech"))
    await factory.refer(amb_id, await factory.candidate("plain", college="1000 Tech"))
    r = (await client.get("/ambassador/referrals?q=100%25", headers=who.headers)).json()
    assert r["total"] == 1 and r["items"][0]["college"] == "100% Tech"


# ---------- staff ----------
async def test_staff_creates_ambassadors(client, admin, alice, bob):
    h = admin.headers
    r = await client.post("/admin/ambassadors", headers=h, json={"candidate": "ALICE"})
    assert r.status_code == 201
    made = r.json()
    assert made["name"] == "Alice" and made["is_active"] and made["referrals"] == 0
    assert made["referral_code"].startswith("OJ27-") and len(made["referral_code"]) == 11
    assert (made["commission_paise"], made["rate_paise"]) == (None, settings.ambassador_commission_paise)
    # found by OJASS ID or email as well, with an own code and rate
    ojass = await scalar(select(Candidate.ojass_id).where(Candidate.id == bob.id))
    r = await client.post("/admin/ambassadors", headers=h,
                          json={"candidate": ojass.lower(), "referral_code": " bobby27 ", "commission_paise": 8000})
    assert r.status_code == 201 and r.json()["referral_code"] == "BOBBY27" and r.json()["rate_paise"] == 8000
    rows = (await client.get("/admin/ambassadors", headers=h)).json()
    assert [x["username"] for x in rows] == ["bob", "alice"]
    assert (await client.get("/admin/ambassadors?q=bobby", headers=h)).json()[0]["username"] == "bob"
    assert (await client.get("/admin/ambassadors?active=false", headers=h)).json() == []
    audited = await scalars(select(AuditLog.action).where(AuditLog.entity == "ambassador"))
    assert audited == ["ambassador.created"] * 2


async def test_create_ambassador_errors(client, admin, alice, bob):
    h = admin.headers
    assert (await client.post("/admin/ambassadors", headers=h, json={"candidate": "nobody"})).status_code == 404
    await client.post("/admin/ambassadors", headers=h, json={"candidate": "alice", "referral_code": "SAMECODE"})
    assert (await client.post("/admin/ambassadors", headers=h, json={"candidate": "alice"})).status_code == 409
    r = await client.post("/admin/ambassadors", headers=h, json={"candidate": "bob", "referral_code": "samecode"})
    assert r.status_code == 409
    for bad in ("ab", "has space", "x" * 21, "no_underscores"):
        r = await client.post("/admin/ambassadors", headers=h, json={"candidate": "bob", "referral_code": bad})
        assert r.status_code == 422, bad
    r = await client.post("/admin/ambassadors", headers=h, json={"candidate": "bob", "commission_paise": -1})
    assert r.status_code == 422
    await execute(update(Candidate).where(Candidate.id == bob.id).values(deleted_at=when()))
    assert (await client.post("/admin/ambassadors", headers=h, json={"candidate": "bob"})).status_code == 404


async def test_update_ambassador(client, admin, factory, amb):
    who, amb_id = amb
    h, url = admin.headers, f"/admin/ambassadors/{amb_id}"
    r = await client.patch(url, headers=h, json={"commission_paise": 9000})
    assert (r.json()["commission_paise"], r.json()["rate_paise"]) == (9000, 9000)
    r = await client.patch(url, headers=h, json={"commission_paise": None})  # back to the default rate
    assert (r.json()["commission_paise"], r.json()["rate_paise"]) == (None, settings.ambassador_commission_paise)
    assert (await client.patch(url, headers=h, json={"referral_code": None})).status_code == 422
    assert (await client.patch(url, headers=h, json={"is_active": None})).status_code == 422
    other = await factory.candidate("zed", paid=True)
    await factory.ambassador(other, "OJ27-ZED000")
    assert (await client.patch(url, headers=h, json={"referral_code": "oj27-zed000"})).status_code == 409
    # the same code again is fine
    assert (await client.patch(url, headers=h, json={"referral_code": CODE})).status_code == 200
    assert (await client.patch("/admin/ambassadors/999", headers=h, json={})).status_code == 404
    audit = await scalars(select(AuditLog).where(AuditLog.action == "ambassador.updated").order_by(AuditLog.id))
    assert audit[0].before["commission_paise"] is None and audit[0].after["commission_paise"] == 9000


async def test_switching_off_and_on_and_changing_the_code(client, admin, outbox, amb):
    who, amb_id = amb
    h, url = admin.headers, f"/admin/ambassadors/{amb_id}"
    await client.patch(url, headers=h, json={"is_active": False})
    assert (await client.get("/ambassador/me", headers=who.headers)).status_code == 403
    mail = await start(client, outbox)
    r = await client.post("/auth/signup/complete", json={**FORM, "token": mail.token, "referral_code": CODE})
    assert r.status_code == 422
    await client.patch(url, headers=h, json={"is_active": True, "referral_code": "NEWCODE1"})
    assert (await client.get("/ambassador/me", headers=who.headers)).json()["referral_code"] == "NEWCODE1"
    assert (await client.post("/auth/signup/complete",
                              json={**FORM, "token": mail.token, "referral_code": CODE})).status_code == 422  # old code
    assert (await client.post("/auth/signup/complete",
                              json={**FORM, "token": mail.token, "referral_code": "NEWCODE1"})).status_code == 201


async def test_staff_sees_ambassador_totals_and_full_referral_rows(client, admin, factory, amb):
    who, amb_id = amb
    p = await factory.candidate("paidone", paid=True)
    u = await factory.candidate("unpaidone")
    await factory.refer(amb_id, p)
    await factory.refer(amb_id, u)
    h = admin.headers
    row = (await client.get(f"/admin/ambassadors/{amb_id}", headers=h)).json()
    assert (row["referrals"], row["paid"], row["earnings_paise"]) == (2, 1, settings.ambassador_commission_paise)
    page = (await client.get(f"/admin/ambassadors/{amb_id}/referrals", headers=h)).json()
    assert page["total"] == 2 and {"username", "ojass_id", "candidate_id"} <= set(page["items"][0])
    by_user = (await client.get(f"/admin/ambassadors/{amb_id}/referrals?q=unpaidone", headers=h)).json()
    assert [i["username"] for i in by_user["items"]] == ["unpaidone"]
    ojass = await scalar(select(Candidate.ojass_id).where(Candidate.id == p.id))
    by_id = (await client.get(f"/admin/ambassadors/{amb_id}/referrals?q={ojass}", headers=h)).json()
    assert [i["username"] for i in by_id["items"]] == ["paidone"]
    only_paid = (await client.get(f"/admin/ambassadors/{amb_id}/referrals?status=paid", headers=h)).json()
    assert [i["ojass_id"] is not None for i in only_paid["items"]] == [True]
    assert (await client.get("/admin/ambassadors/999/referrals", headers=h)).status_code == 404


@pytest.mark.parametrize("role,can_read", [
    (StaffRole.SUPERADMIN, True), (StaffRole.VIEWER, True),
    (StaffRole.EVENT_COORDINATOR, False), (StaffRole.VOLUNTEER, False),
])
async def test_staff_roles(client, factory, amb, role, can_read):
    _, amb_id = amb
    s = await factory.staff(role)
    read = [("GET", "/admin/ambassadors"), ("GET", f"/admin/ambassadors/{amb_id}"),
            ("GET", f"/admin/ambassadors/{amb_id}/referrals")]
    for method, path in read:
        assert (await client.request(method, path, headers=s.headers)).status_code == (200 if can_read else 403), path
    write_ok = role == StaffRole.SUPERADMIN
    r = await client.post("/admin/ambassadors", headers=s.headers, json={"candidate": "nobody"})
    assert r.status_code == (404 if write_ok else 403)  # 404: allowed, but there is no such person
    r = await client.patch(f"/admin/ambassadors/{amb_id}", headers=s.headers, json={"is_active": False})
    assert r.status_code == (200 if write_ok else 403)


async def test_candidates_and_anonymous_cannot_use_admin_endpoints(client, amb):
    who, amb_id = amb
    for headers in ({}, who.headers):
        assert (await client.get("/admin/ambassadors", headers=headers)).status_code == 401
        assert (await client.post("/admin/ambassadors", headers=headers, json={"candidate": "x"})).status_code == 401
        assert (await client.patch(f"/admin/ambassadors/{amb_id}", headers=headers, json={})).status_code == 401
