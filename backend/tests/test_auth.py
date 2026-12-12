import pytest
from sqlalchemy import func, select

from app.models import AuthSession, SignupToken
from tests.factories import execute, scalar
from tests.util import HOST_COLLEGE, PASSWORD, when

FORM = dict(name="New Person", username="newperson", password="password123", gender="F", college="ABC College")


async def start(client, outbox, email="new@gmail.com"):
    r = await client.post("/auth/signup/start", json={"email": email})
    assert r.status_code == 200
    return outbox[-1].token


async def test_signup_end_to_end(client, outbox):
    token = await start(client, outbox, "  New@Gmail.com ")
    assert outbox[0].to == "new@gmail.com"
    r = await client.post("/auth/signup/complete", json={**FORM, "token": token, "username": " NewPerson "})
    assert r.status_code == 201
    me = r.json()["candidate"]
    assert (me["username"], me["email_verified"], me["paid"], me["fee_paise"]) == ("newperson", True, False, 50000)
    auth = {"authorization": f"Bearer {r.json()['token']}"}
    assert (await client.get("/me", headers=auth)).status_code == 200
    # the link is single use
    again = await client.post("/auth/signup/complete", json={**FORM, "token": token, "username": "other"})
    assert again.status_code == 400


async def test_signup_for_existing_account_answers_the_same(client, outbox, alice):
    a = await client.post("/auth/signup/start", json={"email": alice.email})
    b = await client.post("/auth/signup/start", json={"email": "fresh@gmail.com"})
    assert a.json() == b.json()
    assert "already have" in outbox[0].subject
    assert await scalar(select(func.count()).select_from(SignupToken)) == 1


@pytest.mark.parametrize("college", [None, "NIT Jamshedpur", "whatever"])
async def test_institute_email_sets_college_and_fee(client, outbox, college):
    token = await start(client, outbox, "abc@nitjsr.ac.in")
    r = await client.post("/auth/signup/complete", json={**FORM, "college": college, "token": token})
    me = r.json()["candidate"]
    assert (me["is_nitjsr"], me["college"], me["fee_paise"]) == (True, HOST_COLLEGE, 30000)


@pytest.mark.parametrize("email", ["a@evilnitjsr.ac.in", "a@nitjsr.ac.in.evil.com"])
async def test_lookalike_domains_are_not_host_students(client, outbox, email):
    token = await start(client, outbox, email)
    r = await client.post("/auth/signup/complete", json={**FORM, "token": token})
    assert r.json()["candidate"]["is_nitjsr"] is False


@pytest.mark.parametrize("college", [None, "NIT Jamshedpur", "  nit-jsr ", "NITJ",
                                     "National Institute of Technology, Jamshedpur"])
async def test_outsider_college_rules(client, outbox, college):
    token = await start(client, outbox)
    r = await client.post("/auth/signup/complete", json={**FORM, "college": college, "token": token})
    assert r.status_code == 422
    # a fixable mistake must not burn the link
    assert (await client.post("/auth/signup/complete", json={**FORM, "token": token})).status_code == 201


@pytest.mark.parametrize("field,value", [
    ("token", "short"), ("token", "x" * 201), ("name", " a "), ("name", "x" * 101),
    ("username", "ab"), ("username", "a" * 31), ("username", "bad name"), ("username", "é_user"),
    ("password", "x" * 7), ("password", "x" * 129), ("gender", "X"), ("college", "a"), ("college", "c" * 151),
    ("phone", "123456"), ("phone", "1" * 16), ("phone", "12-345-6789"),
    ("year_of_study", 0), ("year_of_study", 9), ("city", "c" * 61), ("name", None), ("username", 5),
])
async def test_signup_field_validation(client, field, value):
    r = await client.post("/auth/signup/complete", json={**FORM, "token": "t" * 20, field: value})
    assert r.status_code == 422


@pytest.mark.parametrize("field,value", [
    ("name", "ab"), ("username", "abc"), ("username", "a" * 30), ("password", "x" * 8), ("password", "x" * 128),
    ("phone", "+9999999"), ("phone", "1" * 15), ("year_of_study", 1), ("year_of_study", 8), ("city", ""),
])
async def test_signup_boundaries_accepted(client, outbox, field, value):
    token = await start(client, outbox)
    r = await client.post("/auth/signup/complete", json={**FORM, "token": token, field: value})
    assert r.status_code == 201, r.text


async def test_signup_conflicts_and_expiry(client, outbox, alice):
    token = await start(client, outbox)
    r = await client.post("/auth/signup/complete", json={**FORM, "token": token, "username": "alice"})
    assert r.status_code == 409
    await execute(SignupToken.__table__.update().values(expires_at=when(seconds=-1)))
    r = await client.post("/auth/signup/complete", json={**FORM, "token": token})
    assert r.status_code == 400


async def test_second_link_for_same_email_cannot_create_twice(client, outbox):
    first, second = await start(client, outbox), await start(client, outbox)
    assert (await client.post("/auth/signup/complete", json={**FORM, "token": first})).status_code == 201
    r = await client.post("/auth/signup/complete", json={**FORM, "token": second, "username": "other"})
    assert r.status_code == 409


@pytest.mark.parametrize("path,limit", [("/auth/signup/start", 3), ("/auth/forgot-password", 3)])
async def test_email_rate_limit_per_address(client, path, limit):
    for _ in range(limit):
        assert (await client.post(path, json={"email": "x@gmail.com"})).status_code == 200
    assert (await client.post(path, json={"email": "X@gmail.com"})).status_code == 429


@pytest.mark.parametrize("path,limit", [("/auth/signup/start", 10), ("/auth/forgot-password", 5)])
async def test_email_rate_limit_per_ip(client, path, limit):
    ip = {"x-forwarded-for": "1.1.1.1, 10.0.0.1"}
    for i in range(limit):
        assert (await client.post(path, json={"email": f"x{i}@gmail.com"}, headers=ip)).status_code == 200
    assert (await client.post(path, json={"email": "y@gmail.com"}, headers=ip)).status_code == 429
    assert (await client.post(path, json={"email": "y@gmail.com"},
                              headers={"x-forwarded-for": "2.2.2.2"})).status_code == 200


async def test_signup_complete_rate_limit(client):
    for _ in range(20):
        assert (await client.post("/auth/signup/complete", json={**FORM, "token": "t" * 20})).status_code == 400
    assert (await client.post("/auth/signup/complete", json={**FORM, "token": "t" * 20})).status_code == 429


@pytest.mark.parametrize("body", [{}, {"email": ""}, {"email": "nope"}, {"email": None}, {"email": 1}])
@pytest.mark.parametrize("path", ["/auth/signup/start", "/auth/forgot-password"])
async def test_bad_email(client, path, body):
    assert (await client.post(path, json=body)).status_code == 422


@pytest.mark.parametrize("ident", ["alice", "  ALICE ", "alice@gmail.com"])
async def test_login_logout(client, alice, ident):
    r = await client.post("/auth/login", json={"identifier": ident, "password": PASSWORD})
    assert r.status_code == 200 and r.json()["candidate"]["paid"] is True
    auth = {"authorization": f"Bearer {r.json()['token']}"}
    assert (await client.post("/auth/logout", headers=auth)).status_code == 204
    assert (await client.get("/me", headers=auth)).status_code == 401
    assert (await client.get("/me", headers=alice.headers)).status_code == 200  # other session untouched


async def test_logout_without_token(client):
    assert (await client.post("/auth/logout")).status_code == 204


async def test_login_failures_look_identical(client, factory):
    await factory.candidate("blocked", active=False)
    await factory.candidate("real")
    answers = [await client.post("/auth/login", json={"identifier": i, "password": p}) for i, p in
               [("real", "wrong"), ("ghost", PASSWORD), ("blocked", PASSWORD)]]
    assert {(r.status_code, r.text) for r in answers} == {(401, answers[0].text)}


@pytest.mark.parametrize("body", [{}, {"identifier": "", "password": "x"}, {"identifier": "a", "password": ""},
                                  {"identifier": "a" * 255, "password": "x"},
                                  {"identifier": "a", "password": "x" * 129}])
async def test_login_validation(client, body):
    assert (await client.post("/auth/login", json=body)).status_code == 422


async def test_login_lockout_applies_even_to_right_password(client, alice):
    for _ in range(5):
        await client.post("/auth/login", json={"identifier": "alice", "password": "no"})
    r = await client.post("/auth/login", json={"identifier": "ALICE", "password": PASSWORD})
    assert r.status_code == 429


async def test_login_ip_lockout(client, alice):
    for i in range(30):
        await client.post("/auth/login", json={"identifier": f"ghost{i}", "password": "no"})
    r = await client.post("/auth/login", json={"identifier": "alice", "password": PASSWORD})
    assert r.status_code == 429


async def test_expired_blocked_and_deleted_sessions(client, factory):
    a, b, c = [await factory.candidate() for _ in range(3)]
    from app.models import Candidate
    await execute(AuthSession.__table__.update().where(AuthSession.candidate_id == a.id).values(expires_at=when(seconds=-1)))
    await execute(Candidate.__table__.update().where(Candidate.id == b.id).values(is_active=False))
    await execute(Candidate.__table__.update().where(Candidate.id == c.id).values(deleted_at=when()))
    for who in (a, b, c):
        assert (await client.get("/me", headers=who.headers)).status_code == 401


async def test_password_reset(client, outbox, alice):
    assert (await client.post("/auth/forgot-password", json={"email": alice.email})).status_code == 200
    token = outbox[-1].token
    r = await client.post("/auth/reset-password", json={"token": token, "new_password": "brandnew123"})
    assert r.status_code == 200
    assert (await client.get("/me", headers=alice.headers)).status_code == 401  # signed out everywhere
    for pw, code in ((PASSWORD, 401), ("brandnew123", 200)):
        assert (await client.post("/auth/login", json={"identifier": "alice", "password": pw})).status_code == code
    r = await client.post("/auth/reset-password", json={"token": token, "new_password": "brandnew456"})
    assert r.status_code == 400


async def test_reset_expired_or_unknown(client, outbox, alice):
    from app.models import EmailToken
    await client.post("/auth/forgot-password", json={"email": alice.email})
    await execute(EmailToken.__table__.update().values(expires_at=when(seconds=-1)))
    for token in (outbox[-1].token, "u" * 20):
        r = await client.post("/auth/reset-password", json={"token": token, "new_password": "brandnew123"})
        assert r.status_code == 400


@pytest.mark.parametrize("body", [{}, {"token": "short", "new_password": "x" * 8},
                                  {"token": "t" * 20, "new_password": "x" * 7},
                                  {"token": "t" * 20, "new_password": "x" * 129}])
async def test_reset_validation(client, body):
    assert (await client.post("/auth/reset-password", json=body)).status_code == 422


async def test_forgot_password_silent_for_unknown_or_blocked(client, outbox, factory):
    blocked = await factory.candidate(active=False)
    for email in ("ghost@gmail.com", blocked.email):
        assert (await client.post("/auth/forgot-password", json={"email": email})).status_code == 200
    assert outbox == []
