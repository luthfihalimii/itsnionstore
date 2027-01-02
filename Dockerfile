FROM docker.io/oven/bun:1.4.3 AS bun
FROM docker.io/library/node:24.21.0-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY bun.lock package.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY packages/shared/ packages/shared/
RUN bun install --frozen-lockfile --filter @topup/api
WORKDIR /app/apps/api
COPY apps/api/prisma7.config.ts ./
COPY apps/api/prisma/schema.prisma prisma/
RUN node_modules/.bin/prisma generate --config prisma7.config.ts

FROM deps AS build
RUN cd /app && bun install --frozen-lockfile --filter @topup/api --filter topup-platform
COPY apps/api/tsconfig.json ./
COPY apps/api/src/ src/
RUN bun run build

FROM base AS runtime
COPY --from=deps /app/node_modules node_modules/
COPY --from=build /app/packages/shared packages/shared/
WORKDIR /app/apps/api
COPY --from=deps /app/apps/api/node_modules node_modules/
COPY --from=build /app/apps/api/dist dist/
COPY apps/api/prisma7.config.ts ./
COPY apps/api/prisma/ prisma/
COPY deploy/entrypoint.sh /usr/local/bin/store-entrypoint.sh
USER node
EXPOSE 3001
ENTRYPOINT ["sh", "/usr/local/bin/store-entrypoint.sh"]
CMD ["node", "dist/main.js"]
