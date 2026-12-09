# Ojass'27

this repo contains the frontend and backend for the Ojass'27 website.

## Setup

git clone https://github.com/pcon-jsr/ojass-web

## Development

docker compose -f docker-compose.yml \
-f docker-compose.dev.yml up --build

## Production

docker compose -f docker-compose.yml \
-f docker-compose.prod.yml up -d --build