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

### Accessing Services

| Service | URL |
|---|---|
| Frontend | As configured in your development setup |
| Backend API | http://localhost:8000 |
| Swagger UI | http://localhost:8000/docs |
| ReDoc | http://localhost:8000/redoc |
| PostgreSQL | localhost:5432 |

Swagger documentation is available when the backend environment is configured as `dev`.
