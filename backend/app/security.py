import asyncio
import hashlib
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from starlette.concurrency import run_in_threadpool

# Argon2id at the OWASP minimum (19 MiB, 2 passes). The library default uses 64 MiB per hash, so a rush of logins
# could use gigabytes of memory. Hashes made with other settings still verify (the settings are stored in the hash).
_hasher = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)
_gates: dict[int, asyncio.Semaphore] = {}


def _gate() -> asyncio.Semaphore:
    """At most 4 hashes at once per worker process: bounds memory and CPU during login rushes."""
    return _gates.setdefault(id(asyncio.get_running_loop()), asyncio.Semaphore(4))
# used so that a login for an unknown user takes as long as for a known one
DUMMY_HASH = _hasher.hash("dummy-password-for-timing")


async def hash_password(password: str) -> str:
    async with _gate():
        return await run_in_threadpool(_hasher.hash, password)


async def verify_password(password_hash: str, password: str) -> bool:
    def _check() -> bool:
        try:
            return _hasher.verify(password_hash, password)
        except (VerificationError, InvalidHashError):
            return False

    async with _gate():
        return await run_in_threadpool(_check)


def new_token() -> str:
    """Random token sent to the user (email link or login bearer token)."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """Only this hash is stored in the database."""
    return hashlib.sha256(token.encode()).hexdigest()
