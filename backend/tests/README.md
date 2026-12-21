# Backend tests

Needs a running PostgreSQL. Tests use a separate `<your db>_test` database (created automatically,
wiped on every run), so the database user needs permission to create it.

From `backend/`:

    pip install -r requirements-test.txt
    export DATABASE_URL=postgresql+asyncpg://USER:PASSWORD@localhost:5432/ojass
    python -m pytest
    python -m pytest --cov --cov-report=term-missing

With the Docker dev stack (from the repo root):

    docker compose -f docker-compose.yml -f docker-compose.dev.yml exec api \
      sh -c "pip install -r requirements-test.txt && python -m pytest"

`test_ambassador.py` covers referral codes at signup, the ambassador's own view (totals, earnings, privacy, filters) and staff management of ambassadors.

`test_regressions.py` guards fixed defects: odd input must never cause a 500, and races must not break the data rules.

`test_bootstrap`-style checks (first admin, tables) live in `test_internals.py`. The test setup wipes the whole `<db>_test` database at the start of each run.