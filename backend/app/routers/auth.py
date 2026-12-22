from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import delete, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app import ratelimit
from app.config import HOST_COLLEGE_NAME, HOST_EMAIL_DOMAIN, is_host_college_name, settings
from app.db import get_session
from app.deps import bearer
from app.email import send_email
from app.models import Ambassador, AuthSession, Candidate, EmailToken, Referral, SignupToken, TokenPurpose
from app.routers.me import build_me
from app.schemas.auth import (
    EmailIn,
    LoginIn,
    LoginOut,
    MessageOut,
    ResetPasswordIn,
    SignupCompleteIn,
    SignupStartIn,
)
from app.security import (
    DUMMY_HASH, hash_password, hash_token, new_token, verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])

TOO_MANY = HTTPException(status_code=429, detail="Too many attempts. Try again later.")


def client_ip(request: Request) -> str:
    # The API is only reachable through Caddy, which sets X-Forwarded-For to the real client IP.
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def now() -> datetime:
    return datetime.now(timezone.utc)


async def issue_email_token(
    db: AsyncSession, candidate_id: int, purpose: TokenPurpose, ttl: timedelta
) -> str:
    raw = new_token()
    db.add(EmailToken(
        candidate_id=candidate_id, purpose=purpose,
        token_hash=hash_token(raw), expires_at=now() + ttl,
    ))
    return raw


@router.post("/signup/start", response_model=MessageOut)
async def signup_start(body: SignupStartIn, request: Request, bg: BackgroundTasks, db: AsyncSession = Depends(get_session)):
    """Step 1: send a link to the address. No account exists until the link is used.

    The answer is always the same, so this cannot be used to find out who is registered.
    """
    ip = client_ip(request)
    generic = MessageOut(message="If this email can be used, we sent a link to continue. Check your inbox.")
    if await ratelimit.too_many(db, f"signupstart:{ip}", 1000, 3600) or \
            await ratelimit.too_many(db, f"signupstart:{body.email}", 3, 3600):
        raise TOO_MANY
    await ratelimit.record(db, f"signupstart:{ip}", f"signupstart:{body.email}")

    exists = await db.scalar(select(Candidate.id).where(Candidate.email == body.email, Candidate.deleted_at.is_(None)))
    if exists:
        bg.add_task(
            send_email, body.email, "You already have an OJASS account",
            "Someone (hopefully you) tried to sign up for OJASS with this email, but it already has an account.\n\n"
            f"Log in: {settings.frontend_url}/login\nForgot your password? {settings.frontend_url}/forgot-password\n"
            "If this is unexpected, please contact OJASS team for support.\n\n"
            "Best Regards\n"
            "OJASS Team",
        )
        return generic

    raw = new_token()
    db.add(SignupToken(email=body.email, token_hash=hash_token(raw),
                       expires_at=now() + timedelta(hours=settings.verify_token_hours)))
    await db.commit()
    link = f"{settings.frontend_url}/signup/complete?token={raw}"
    if body.referral_code:  # keeps the code even if the email is opened on another device
        link += f"&ref={body.referral_code}"
    bg.add_task(
        send_email, body.email, "Create your OJASS account",
        f"Hi,\n\nOpen this link to finish creating your OJASS account:\n{link}\n\n"
        f"The link is valid for {settings.verify_token_hours} hours. If you did not ask for this, ignore this email.\n",
    )
    return generic


@router.post("/signup/complete", status_code=201, response_model=LoginOut)
async def signup_complete(body: SignupCompleteIn, request: Request, db: AsyncSession = Depends(get_session)):
    """Step 2: the email is proven by the link, so the account is created already verified and logged in."""
    ip = client_ip(request)
    if await ratelimit.too_many(db, f"signupdone:{ip}", 1000, 3600):
        raise TOO_MANY
    await ratelimit.record(db, f"signupdone:{ip}")

    token = await db.scalar(
        select(SignupToken).where(
            SignupToken.token_hash == hash_token(body.token),
            SignupToken.used_at.is_(None),
            SignupToken.expires_at > now(),
        ).with_for_update()
    )
    if token is None:
        raise HTTPException(status_code=400, detail="This link is invalid or has expired. Start again.")
    email = token.email

    # NIT Jamshedpur students are recognised by their institute email, which this link just proved.
    is_nitjsr = email.endswith("@" + HOST_EMAIL_DOMAIN)
    if is_nitjsr:
        college = HOST_COLLEGE_NAME
    else:
        if not body.college:
            raise HTTPException(status_code=422, detail="College is required")
        if is_host_college_name(body.college):
            raise HTTPException(
                status_code=422,
                detail=f"NIT Jamshedpur students must sign up with their @{HOST_EMAIL_DOMAIN} email",
            )
        college = body.college

    # Problems the candidate can fix keep the link valid (the token is only used up on success).
    if await db.scalar(select(Candidate.id).where(Candidate.username == body.username)):
        raise HTTPException(status_code=409, detail="Username already taken")
    if await db.scalar(select(Candidate.id).where(Candidate.email == email)):
        raise HTTPException(status_code=409, detail="This email already has an account")

    ambassador_id = None
    if body.referral_code:
        ambassador_id = await db.scalar(select(Ambassador.id).where(
            Ambassador.referral_code == body.referral_code, Ambassador.is_active.is_(True)))
        if ambassador_id is None:
            raise HTTPException(status_code=422, detail="This referral code is not valid. Check it or leave it empty.")

    candidate = Candidate(
        username=body.username, name=body.name, email=email, email_verified=True, gender=body.gender,
        phone=body.phone, college=college, is_nitjsr=is_nitjsr, year_of_study=body.year_of_study,
        city=body.city, password_hash=await hash_password(body.password),
    )
    db.add(candidate)
    token.used_at = now()
    try:
        await db.flush()
    except IntegrityError:  # someone took the username/email a moment ago
        await db.rollback()
        raise HTTPException(status_code=409, detail="Username or email already registered")
    if ambassador_id is not None:
        db.add(Referral(ambassador_id=ambassador_id, candidate_id=candidate.id))

    raw = new_token()
    expires = now() + timedelta(days=settings.session_days)
    db.add(AuthSession(candidate_id=candidate.id, token_hash=hash_token(raw), expires_at=expires))
    await db.commit()
    return LoginOut(token=raw, expires_at=expires, candidate=await build_me(db, candidate))


@router.post("/login", response_model=LoginOut)
async def login(body: LoginIn, request: Request, db: AsyncSession = Depends(get_session)):
    ident = body.identifier.strip().lower()
    ip = client_ip(request)
    attempt = await ratelimit.reserve(db, {f"login:{ident}": 5, f"loginip:{ip}": 500}, 900)
    if attempt is None:
        raise TOO_MANY

    candidate = await db.scalar(
        select(Candidate).where(
            or_(Candidate.email == ident, Candidate.username == ident),
            Candidate.deleted_at.is_(None),
        )
    )
    password_ok = await verify_password(candidate.password_hash if candidate else DUMMY_HASH, body.password)
    if candidate is None or not password_ok or not candidate.is_active:
        raise HTTPException(status_code=401, detail="Invalid username/email or password")

    await ratelimit.release(db, attempt)  # only failures count
    raw = new_token()
    expires = now() + timedelta(days=settings.session_days)
    db.add(AuthSession(candidate_id=candidate.id, token_hash=hash_token(raw), expires_at=expires))
    await db.commit()
    return LoginOut(token=raw, expires_at=expires, candidate=await build_me(db, candidate))


@router.post("/logout", status_code=204)
async def logout(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: AsyncSession = Depends(get_session),
):
    if creds:
        await db.execute(delete(AuthSession).where(AuthSession.token_hash == hash_token(creds.credentials)))
        await db.commit()
    return Response(status_code=204)


@router.post("/forgot-password", response_model=MessageOut)
async def forgot_password(
    body: EmailIn, request: Request, bg: BackgroundTasks, db: AsyncSession = Depends(get_session)
):
    ip = client_ip(request)
    generic = MessageOut(message="If that email is registered, a reset link was sent.")
    if await ratelimit.too_many(db, f"forgot:{ip}", 200, 3600) or \
            await ratelimit.too_many(db, f"forgot:{body.email}", 3, 3600):
        raise TOO_MANY
    await ratelimit.record(db, f"forgot:{ip}", f"forgot:{body.email}")

    candidate = await db.scalar(
        select(Candidate).where(Candidate.email == body.email, Candidate.deleted_at.is_(None))
    )
    if candidate and candidate.is_active:
        raw = await issue_email_token(
            db, candidate.id, TokenPurpose.RESET_PASSWORD, timedelta(minutes=settings.reset_token_minutes)
        )
        await db.commit()
        link = f"{settings.frontend_url}/reset-password?token={raw}"
        text = (
            f"Hi {candidate.name},\n\nReset your OJASS password using this link:\n{link}\n\n"
            f"It is valid for {settings.reset_token_minutes} minutes. "
            "If you did not ask for this, ignore this email.\n"
        )
        bg.add_task(send_email, candidate.email, "Reset your OJASS password", text)
    return generic


@router.post("/reset-password", response_model=MessageOut)
async def reset_password(body: ResetPasswordIn, db: AsyncSession = Depends(get_session)):
    # Lock the account first, so two reset links used at the same moment run one after the other.
    await db.execute(
        select(Candidate.id)
        .join(EmailToken, EmailToken.candidate_id == Candidate.id)
        .where(EmailToken.token_hash == hash_token(body.token))
        .with_for_update(of=Candidate)
    )
    token = await db.scalar(
        select(EmailToken).where(
            EmailToken.token_hash == hash_token(body.token),
            EmailToken.purpose == TokenPurpose.RESET_PASSWORD,
            EmailToken.used_at.is_(None),
            EmailToken.expires_at > now(),
        )
    )
    if token is None:
        raise HTTPException(status_code=400, detail="Invalid or expired link")
    # this also cancels every older or newer reset link for the account
    await db.execute(
        update(EmailToken).where(
            EmailToken.candidate_id == token.candidate_id,
            EmailToken.purpose == TokenPurpose.RESET_PASSWORD,
            EmailToken.used_at.is_(None),
        ).values(used_at=now())
    )
    await db.execute(
        update(Candidate).where(Candidate.id == token.candidate_id)
        .values(password_hash=await hash_password(body.new_password), email_verified=True)
    )
    await db.execute(delete(AuthSession).where(AuthSession.candidate_id == token.candidate_id))
    await db.commit()
    return MessageOut(message="Password updated. Please log in.")
