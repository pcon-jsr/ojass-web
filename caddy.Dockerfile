# Builds the public website, the admin panel and the ambassador dashboard and ships all three inside Caddy
FROM node:22-alpine AS web
WORKDIR /app
COPY web/package*.json ./
RUN npm install --no-audit --no-fund
COPY web/ .
RUN npm run build

FROM node:22-alpine AS admin
WORKDIR /app
COPY admin/package*.json ./
RUN npm install --no-audit --no-fund
COPY admin/ .
RUN npm run build

FROM node:22-alpine AS ambassador
WORKDIR /app
COPY ambassador/package*.json ./
RUN npm install --no-audit --no-fund
COPY ambassador/ .
RUN npm run build

FROM caddy:2-alpine
COPY --from=web /app/dist /srv/web
COPY --from=admin /app/dist /srv/admin
COPY --from=ambassador /app/dist /srv/ambassador