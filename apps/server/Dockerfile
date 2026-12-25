# Builds the API server from the monorepo root: docker build -f apps/server/Dockerfile .
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/economy/package.json packages/economy/
COPY packages/game-core/package.json packages/game-core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @tycoon/server... --filter @tycoon/web...
COPY packages/economy packages/economy
COPY packages/game-core packages/game-core
COPY apps/server apps/server
COPY apps/web apps/web
RUN pnpm --filter @tycoon/server build \
 && pnpm --filter @tycoon/server deploy --prod --legacy /out \
 && cp -r apps/server/dist apps/server/migrations /out/ \
 && pnpm --filter @tycoon/web build:admin \
 && cp -r apps/web/dist-admin /out/panel

FROM node:22-alpine
WORKDIR /app
COPY --from=build /out ./
ENV NODE_ENV=production
# The admin panel's page (dist/admin.js serves it).
ENV ADMIN_WEB_DIR=/app/panel
EXPOSE 3000
CMD ["node", "dist/main.js"]
