# The web game and its reverse proxy, built from the monorepo root:
#   docker build -f sunucu/web.Dockerfile .
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/economy/package.json packages/economy/
COPY packages/game-core/package.json packages/game-core/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @tycoon/web...
COPY packages/economy packages/economy
COPY packages/game-core packages/game-core
COPY apps/web apps/web
RUN pnpm --filter @tycoon/web build

FROM caddy:2-alpine
COPY sunucu/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
