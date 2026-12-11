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

Start the development environment:

```bash
docker compose -f docker-compose.yml \
-f docker-compose.dev.yml up --build
```

## Production

Start the production environment:

```bash
docker compose -f docker-compose.yml \
-f docker-compose.prod.yml up -d --build
```

---

| Service | URL |
|---|---|
| Backend API | http://localhost:8000 |
| Swagger UI | http://localhost:8000/docs |

Swagger api documentation is available when the backend environment is configured as `dev`.

---

## Database

### Initialization

```bash
docker compose exec api python -m app.init_db
```

20 tables will be created.

You may either view the data in DBeaver(GUI) or from the CLI itself.

Refer to the DB credentials from .env.
