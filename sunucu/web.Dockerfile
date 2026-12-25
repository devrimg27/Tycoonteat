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

# The phone app's web part, for updates without the store. Only with a fixed address: the app has
# to find the server under the same name for good.
FROM build AS app
ARG ALAN_ADI
ARG UPDATE_PUBLIC_KEY
RUN mkdir -p apps/web/dist-app \
 && if [ -n "$ALAN_ADI" ]; then \
      cd apps/web \
      && BUILT_IN=0 VITE_API_URL="https://$ALAN_ADI/api" VITE_UPDATE_KEY="$UPDATE_PUBLIC_KEY" \
         pnpm exec vite build -c vite.app.config.ts; \
    fi

# Signs it, once, and leaves it where the web server reads it.
FROM node:22-alpine AS update
WORKDIR /app
COPY apps/web/scripts/update.ts scripts/update.ts
COPY apps/web/native.json native.json
COPY --from=app /repo/apps/web/dist-app web
CMD ["node", "--no-warnings", "scripts/update.ts", "publish", "web", "/guncelleme"]

FROM caddy:2-alpine
COPY sunucu/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
