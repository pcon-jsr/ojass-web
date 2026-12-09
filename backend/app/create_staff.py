"""Create a staff account (run once to make the first SUPERADMIN):

    docker compose exec api python -m app.create_staff --username admin --role SUPERADMIN

Roles: SUPERADMIN, EVENT_COORDINATOR, DESK_VOLUNTEER, VIEWER. The password is asked interactively (any length).
"""
import argparse
import asyncio
import getpass
import sys

from sqlalchemy import select

from app.db import SessionLocal, engine
from app.models import Staff, StaffRole
from app.security import hash_password


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--username", required=True)
    ap.add_argument("--role", required=True, choices=[r.value for r in StaffRole])
    args = ap.parse_args()

    password = getpass.getpass("Password: ")
    if not password:
        sys.exit("Password cannot be empty")
    if getpass.getpass("Repeat password: ") != password:
        sys.exit("Passwords do not match")

    username = args.username.strip().lower()
    async with SessionLocal() as db:
        if await db.scalar(select(Staff.id).where(Staff.username == username)):
            sys.exit("A staff member with that username already exists")
        db.add(Staff(username=username, role=StaffRole(args.role), password_hash=await hash_password(password)))
        await db.commit()
    await engine.dispose()
    print(f"created {args.role} '{username}'")


if __name__ == "__main__":
    asyncio.run(main())
