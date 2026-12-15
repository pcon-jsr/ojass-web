"""Test setup. Runs against a SEPARATE database called ojass_test."""
import os
import shutil
import sys
import tempfile

from sqlalchemy.engine import make_url

# ---- settings must be in place BEFORE any `app` import ----
_url = make_url(os.environ["DATABASE_URL"])
if not (_url.database or "").endswith("_test"):
    _url = _url.set(database=f"{_url.database}_test")
os.environ["DATABASE_URL"] = _url.render_as_string(hide_password=False)
os.environ["ENV"] = "test"
os.environ["UPLOAD_DIR"] = tempfile.mkdtemp(prefix="ojass-test-uploads-")
os.environ.update({
    "RAZORPAY_KEY_ID": "rzp_test_unit", "RAZORPAY_KEY_SECRET": "unit_key_secret",
    "RAZORPAY_WEBHOOK_SECRET": "unit_webhook_secret", "REGISTRATION_FEE_PAISE": "50000",
    "NITJSR_FEE_PAISE": "30000", "SMTP_HOST": "", "FRONTEND_URL": "http://frontend.test",
    "CORS_ORIGINS": "http://frontend.test", "FEST_YEAR": "27", "MAX_UPLOAD_MB": "1",
})

import asyncpg  # noqa: E402
import httpx  # noqa: E402
import pytest  # noqa: E402
import pytest_asyncio  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app import models  # noqa: E402,F401  (registers every table)
from app.config import settings  # noqa: E402
from app.db import Base, SessionLocal, engine, get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.models import StaffRole  # noqa: E402
from app.payments.gateway import get_gateway  # noqa: E402
from app.security import hash_password  # noqa: E402
from tests.factories import Factory  # noqa: E402
from tests.fakes import FakeGateway, Outbox  # noqa: E402
from tests.util import PASSWORD  # noqa: E402


async def _ensure_database() -> None:
    url = make_url(settings.database_url)
    assert url.database.endswith("_test"), "refusing to run tests against a non-test database"
    conn = await asyncpg.connect(user=url.username, password=url.password, host=url.host,
                                 port=url.port or 5432, database="postgres")
    try:
        if not await conn.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", url.database):
            await conn.execute(f'CREATE DATABASE "{url.database}"')
    finally:
        await conn.close()


@pytest_asyncio.fixture(scope="session", autouse=True)
async def _database():
    await _ensure_database()
    async with engine.begin() as conn:
        # wipe the whole schema (not just the tables we know), so tables from older versions cannot get in the way
        await conn.execute(text("DROP SCHEMA public CASCADE"))
        await conn.execute(text("CREATE SCHEMA public"))
        await conn.run_sync(Base.metadata.create_all)
        await conn.execute(text("CREATE SEQUENCE IF NOT EXISTS ojass_id_seq START 1"))
    yield
    await engine.dispose()


@pytest_asyncio.fixture(autouse=True)
async def _clean_state():
    """Empty every table (and reset counters) before each test, so tests never affect each other."""
    assert make_url(settings.database_url).database.endswith("_test")
    names = ", ".join(f'"{t.name}"' for t in Base.metadata.sorted_tables)
    async with engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {names} RESTART IDENTITY CASCADE"))
        await conn.execute(text("ALTER SEQUENCE ojass_id_seq RESTART WITH 1"))
    shutil.rmtree(settings.upload_dir, ignore_errors=True)
    os.makedirs(settings.upload_dir, exist_ok=True)
    yield


@pytest.fixture(autouse=True)
def outbox(monkeypatch):
    """Capture all outgoing email. Patched everywhere `send_email` was imported."""
    box = Outbox()
    for name, module in list(sys.modules.items()):
        if name.startswith("app.") and hasattr(module, "send_email"):
            monkeypatch.setattr(module, "send_email", box.send)
    return box


@pytest.fixture
def gateway():
    gw = FakeGateway()
    app.dependency_overrides[get_gateway] = lambda: gw
    yield gw
    app.dependency_overrides.pop(get_gateway, None)


@pytest_asyncio.fixture
async def client():
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)  # a crash shows up as a 500 response
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest_asyncio.fixture(scope="session")
async def pw_hash():
    return await hash_password(PASSWORD)


@pytest.fixture
def factory(pw_hash):
    return Factory(pw_hash)


@pytest_asyncio.fixture
async def db():
    async with SessionLocal() as session:
        yield session


@pytest.fixture
def broken_db():
    """Makes every database call fail (for the readiness check)."""
    class Broken:
        async def execute(self, *a, **k):
            raise RuntimeError("database is down")

    async def _broken():
        yield Broken()

    app.dependency_overrides[get_session] = _broken
    yield
    app.dependency_overrides.pop(get_session, None)


# ---- people ----
@pytest_asyncio.fixture
async def alice(factory):
    return await factory.candidate("alice", paid=True)


@pytest_asyncio.fixture
async def bob(factory):
    return await factory.candidate("bob", paid=True)


@pytest_asyncio.fixture
async def cara(factory):
    return await factory.candidate("cara", paid=True)


@pytest_asyncio.fixture
async def dave(factory):
    """Verified but has NOT paid."""
    return await factory.candidate("dave")


@pytest_asyncio.fixture
async def nit(factory):
    return await factory.candidate("nitstu", is_nitjsr=True, paid=True)


@pytest_asyncio.fixture
async def admin(factory):
    return await factory.staff(StaffRole.SUPERADMIN, "admin")


@pytest_asyncio.fixture
async def coord(factory):
    return await factory.staff(StaffRole.EVENT_COORDINATOR, "coord1")


@pytest_asyncio.fixture
async def desk(factory):
    return await factory.staff(StaffRole.VOLUNTEER, "desk1")


@pytest_asyncio.fixture
async def viewer(factory):
    return await factory.staff(StaffRole.VIEWER, "viewer1")
