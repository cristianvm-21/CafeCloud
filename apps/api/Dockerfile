FROM node:24-bookworm-slim AS base
WORKDIR /app

FROM base AS manifests
RUN corepack enable && corepack install --global pnpm@11.2.2
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM manifests AS build
RUN pnpm --filter @cafecloud/api... install --frozen-lockfile
COPY apps/api/ apps/api/
RUN pnpm --filter @cafecloud/api build

FROM manifests AS production-dependencies
RUN pnpm --filter @cafecloud/api... install --prod --frozen-lockfile

FROM base AS runtime
ENV NODE_ENV=production PORT=4000
COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=production-dependencies --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/server.js"]
