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

`test_known_bugs.py` holds strict xfail tests. When you fix one of those bugs the test will "fail"
with XPASS: delete its `@bug(...)` marker.
