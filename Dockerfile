FROM node:20-bookworm-slim AS build

WORKDIR /app

ARG TEST_SUFFIX=""
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .
RUN npm run build${TEST_SUFFIX}

FROM caddy:2.8-alpine

WORKDIR /srv

COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/www ./www

EXPOSE 8080
