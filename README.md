# OJASS '27

Website, admin panel and backend for **OJASS 2k27**, the annual techno-management fest of NIT Jamshedpur.

Participants sign up, add a profile picture, pay the fee to get an OJASS ID, register for events (solo or as a team) and download their ticket.
Staff run everything from the admin panel: events, check-in, payments, accommodation, sponsors, results and campus ambassadors.
Campus ambassadors share a referral code and follow their sign-ups and earnings on their own dashboard.

## What is in the repo

| Folder | What it is | Details |
|---|---|---|
| [`web/`](web/README.md) | Public website (Astro, static files) | [web/README.md](web/README.md) |
| [`admin/`](admin/README.md) | Admin panel (Astro, static files) | [admin/README.md](admin/README.md) |
| [`ambassador/`](ambassador/README.md) | Campus ambassador dashboard (Astro, static files) | [ambassador/README.md](ambassador/README.md) |
| [`backend/`](backend/README.md) | API (FastAPI + PostgreSQL) and its tests | [backend/README.md](backend/README.md) |
| `Caddyfile`, `caddy.Dockerfile` | Web server: HTTPS, serves the three sites, forwards `/api` and `/files` | |
| `docker-compose.yml` | The whole stack: database, API, payment reconciler, Caddy | |
| `docker-compose.dev.yml` | Local overrides (ports, auto-reload) | |

```
browser ──► Caddy ──► website (static)          https://<domain>
                 ├──► admin panel (static)      https://admin.<domain>
                 ├──► ambassador dashboard      https://ambassador.<domain>
                 ├──► /api/*   ──► API ──► PostgreSQL
                 └──► /files/* (uploaded images and rulebooks)
```

## Quick start (development)

You need Docker with Docker Compose.

```bash
git clone https://github.com/pcon-jsr/ojass-web.git
cd ojass-web
cp .env.example .env
```

Open `.env` and set at least `POSTGRES_PASSWORD` and `ADMIN_PASSWORD`. Then:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

That is all. On every start the API creates the database tables and, the first time, the admin login from `ADMIN_USERNAME` and `ADMIN_PASSWORD`.

| Service | URL |
|---|---|
| Website | https://localhost |
| Admin panel | https://admin.localhost |
| Ambassador dashboard | https://ambassador.localhost |
| API | http://localhost:8000 |
| API docs (Swagger, dev only) | http://localhost:8000/docs |

Your browser warns about the local certificate the first time; accept it.
Without SMTP settings, emails (sign-up links, password resets) are printed in the API log: `docker compose logs -f api`.

For the dev stack, add `-f docker-compose.dev.yml` to every `docker compose` command below.

## Production

1. Point DNS for `<domain>`, `admin.<domain>` and `ambassador.<domain>` at your server and open ports 80 and 443.
2. Create `.env` from `.env.example` and set:
   `DOMAIN`, `FRONTEND_URL=https://<domain>`, `CORS_ORIGINS=https://<domain>,https://admin.<domain>,https://ambassador.<domain>`,
   a strong `POSTGRES_PASSWORD` and `ADMIN_PASSWORD`, the SMTP settings, the fees and the Razorpay keys.
3. Start it:

```bash
docker compose up -d --build
```

Caddy gets and renews the HTTPS certificates itself. After editing the `Caddyfile`, run `docker compose restart caddy`.
After the first login, change the admin password in the admin panel (*Account*) and remove `ADMIN_PASSWORD` from `.env`.

### Configuration (`.env`)

| Setting | Meaning |
|---|---|
| `DOMAIN` | Public domain. `localhost` for development |
| `FRONTEND_URL` | Public address of the website, used in email links and file URLs |
| `CORS_ORIGINS` | Comma separated list of the website and admin addresses |
| `FEST_YEAR` | Last two digits of the year; part of every OJASS ID (`OJASS27xxxxx`) |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Database login. Use letters and digits in the password |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | First SUPERADMIN, created on start while no staff account exists |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Outgoing email. If `SMTP_HOST` is empty, emails go to the log |
| `REGISTRATION_FEE_PAISE`, `NITJSR_FEE_PAISE` | Fees in paise (50000 = Rs 500): everyone else / NIT Jamshedpur students |
| `AMBASSADOR_COMMISSION_PAISE` | What a campus ambassador earns for each referral that paid, in paise (5000 = Rs 50). A superadmin can set another rate per ambassador. Default 5000 |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay keys. Start with test keys |

### Payments (Razorpay)

In the Razorpay dashboard add a webhook that points to `https://<domain>/api/payments/webhook`, subscribe it to
`payment.captured`, `order.paid` and `payment.failed`, and put its secret in `RAZORPAY_WEBHOOK_SECRET`.
A `reconcile` service also checks every 10 minutes for payments that went through but were never confirmed
(browser closed, missed webhook) and settles them, so nobody pays without getting an OJASS ID.

### Backups

```bash
backend/scripts/backup.sh
```

Writes a database dump and an archive of the uploaded files to `backups/` and deletes copies older than 14 days.
Run it from cron. `RSYNC_TARGET=user@host:/path/` also copies the backup to another machine. To restore the database:

```bash
docker compose exec -T db sh -c 'pg_restore --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backups/ojass-db-<date>.dump
```

### Starting over

This permanently deletes all participants, payments, events and uploaded files:

```bash
docker compose down -v
docker compose up -d --build
```

The API recreates the tables and the admin login. Removing only `pgdata` (database) or `uploads` (files) works too; see `docker volume ls`.

### Updating the database after code changes

The API only *creates* missing tables; it never changes existing ones. If a new version adds a column to a table that already holds
real data, add it by hand (for example `ALTER TABLE event ADD COLUMN ...;` via `docker compose exec db psql`), or wipe the data as above
while you are still testing.

## Campus ambassadors

An ambassador is a normal participant account that a SUPERADMIN has switched on as an ambassador (admin panel, *Ambassadors*, then *Add ambassador*; find the person by OJASS ID, username or email).
They get a referral code (made automatically, or typed in) and a sign-up link `https://<domain>/signup?ref=<CODE>`.

- Someone who signs up through that link, or types the code on the sign-up form, is recorded as that ambassador's referral. The code is checked at sign-up; an unknown or switched-off code is refused (and the emailed link stays valid).
- Ambassadors log in at `https://ambassador.<domain>` with their normal OJASS email or username and password. They see totals (referrals, paid, not paid, earnings), their code and link, and a searchable list of referrals (name, college, sign-up date, paid or not). They never see anyone's email, phone, username or OJASS ID.
- A referral counts as *paid* once that person has a successful payment (a refund takes it off again). Earnings are *paid referrals × the ambassador's rate*, worked out when the page is opened, so changing a rate changes the figure for all of that ambassador's referrals. Paying ambassadors out is done outside the system.
- Switching an ambassador off (admin panel) closes their dashboard and stops their code at sign-up; referrals already made are kept.

## Staff roles

Created in the admin panel under *Staff* (a SUPERADMIN can add people). More staff can also be added from the command line:

```bash
docker compose exec api python -m app.create_staff --username priya --role EVENT_COORDINATOR
```

| Role | Can |
|---|---|
| `SUPERADMIN` | Everything: events, candidates, ambassadors, payments, accommodation, sponsors, staff, audit log |
| `EVENT_COORDINATOR` | Manage their own events: details, banner, rulebook, registrations, check-in, results |
| `VOLUNTEER` | Check participants in |
| `VIEWER` | Read-only view of the dashboard, events, candidates, ambassadors, payments, accommodation and sponsors |

## Tests

See [backend/tests/README.md](backend/tests/README.md).

## License

MIT, see [LICENSE](LICENSE).