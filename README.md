# Ojass'27

this repo contains the frontend and backend for the Ojass'27 website.

## Setup

Clone the repo:

```bash
git clone https://github.com/pcon-jsr/ojass-web.git
cd ojass-web/
```

Create your environment configuration:

```bash
cp .env.example .env
```

## Development

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

| Service | URL |
|---|---|
| Main Website | https://localhost |
| Admin panel | https://admin.localhost |
| Backend API | http://localhost:8000 |
| Swagger UI | http://localhost:8000/docs |

The browser warns about the local certificate the first time; accept it.
Swagger is only available in development.

## Production

In `.env`, set `DOMAIN`, `FRONTEND_URL=https://<domain>`, `CORS_ORIGINS`,
strong passwords and the SMTP and Razorpay values.
Point DNS for `<domain>` and `admin.<domain>` at the server, open ports 80 and 443, then:

```bash
docker compose up -d --build
```

Caddy gets and renews the HTTPS certificates itself.
After editing the `Caddyfile`, run `docker compose restart caddy`.

---

## Database

### Initialization

```bash
docker compose exec api python -m app.init_db
```

20 tables will be created.

Then create the first admin login:

```bash
docker compose exec api python -m app.create_staff --username admin --role SUPERADMIN
```

You may either view the data in DBeaver(GUI) or from the CLI itself.

Refer to the DB credentials from .env.
