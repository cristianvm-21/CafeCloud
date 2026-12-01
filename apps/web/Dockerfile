FROM node:24-bookworm-slim AS base
WORKDIR /app

FROM base AS build
ENV NEXT_TELEMETRY_DISABLED=1 CAFE_STANDALONE=1
RUN corepack enable && corepack install --global pnpm@11.2.2
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm --filter @cafecloud/web... install --frozen-lockfile
COPY apps/web/ apps/web/
RUN pnpm --filter @cafecloud/web build

FROM base AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
