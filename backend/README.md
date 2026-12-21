# API (`backend/`)

FastAPI + PostgreSQL (SQLAlchemy async). In Docker it starts through `docker-entrypoint.sh`, which first runs `python -m app.bootstrap`:

1. creates any missing database tables, and
2. creates the first SUPERADMIN from `ADMIN_USERNAME` / `ADMIN_PASSWORD`, only while no staff account exists.

Then it starts the server (gunicorn in production, uvicorn with reload in development).

## Layout

```
app/
  main.py          the FastAPI app and router list
  config.py        settings read from the environment (.env)
  models.py        all database tables
  bootstrap.py     what runs on container start
  create_staff.py  command line: add a staff account
  ambassadors.py   campus ambassador helpers: referral codes, rates, paid/unpaid counts, referral lists
  reconcile.py     settles payments that were never confirmed (the `reconcile` service runs it every 10 minutes)
  routers/         public and participant endpoints, and admin_*.py for staff endpoints
  schemas/         request and response shapes
  payments/        Razorpay client and the settle-a-payment logic
  utils/           small shared helpers (events, fees, images, teams, text)
  security.py, deps.py, ratelimit.py, audit.py, email.py, db.py
scripts/backup.sh  database and uploads backup
tests/             see tests/README.md
```

## Things worth knowing

- **Auth.** Participants and staff have separate sessions (bearer tokens). Staff endpoints check the role in `deps.py`.
- **Activation.** A participant's profile picture comes first (`PUT /me/avatar`), then payment. `POST /payments/orders` refuses until a picture exists.
  The OJASS ID is made when a payment is settled. Settling is safe to repeat, so the browser confirmation, the webhook and the reconciler can all arrive.
- **Images.** Every image upload is limited to 3 MB and its type is checked from the file contents (`utils/images.py`). Banners, logos and avatars are then shrunk (1200 / 400 / 512 px) and saved as WebP with Pillow; a file Pillow cannot decode is stored unchanged.
- **Files.** Uploads live in the `uploads` volume under `/data/uploads` and are served by Caddy at `/files`.
- **Campus ambassadors.** An ambassador is a participant plus a row in `ambassador` (code, optional rate, on/off). A signup made with a code adds a row to `referral`.
  A referral is *paid* when that person has a SUCCESS payment; earnings are worked out from that on every request (paid × rate), nothing is stored.
  `/ambassador/*` is for the ambassador (a normal participant login that must also be an active ambassador) and never returns contact details; `/admin/ambassadors*` is for staff.
  Both tables are new, so `bootstrap` creates them on an existing database; no `ALTER TABLE` is needed.
- **Audit log.** Staff actions and payments are recorded in the `audit_log` table.
- **Schema changes.** `bootstrap` creates missing tables but never alters existing ones, so adding a column to a database that holds real data needs a manual `ALTER TABLE`.
- **Docs.** Swagger is at `http://localhost:8000/docs` in development only.

## Useful commands

```bash
docker compose exec api python -m app.create_staff --username priya --role EVENT_COORDINATOR   # add staff
docker compose exec api python -m app.reconcile                                                 # settle payments now
docker compose logs -f api                                                                      # logs (emails too, without SMTP)
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'                       # database shell
``` 