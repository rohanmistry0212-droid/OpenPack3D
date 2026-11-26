# syntax=docker/dockerfile:1
# OpenPack3D – single image serving the web app, API and file storage.

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json turbo.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY packages/geometry/package.json packages/geometry/
COPY packages/document/package.json packages/document/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @openpack3d/web build && pnpm --filter @openpack3d/api build

FROM node:22-bookworm-slim AS runtime
# Ghostscript enables EPS import (runs with -dSAFER). Remove it if you don't need EPS.
RUN apt-get update && apt-get install -y --no-install-recommends ghostscript tini \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --system --uid 10001 --create-home openpack3d
WORKDIR /app
# pnpm's node_modules use symlinks into the root store, so copy both levels.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/drizzle ./apps/api/drizzle
COPY --from=build /app/apps/web/dist ./web
WORKDIR /app/apps/api
ENV NODE_ENV=production \
    PORT=4000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    WEB_DIST=/app/web \
    MIGRATIONS_DIR=/app/apps/api/drizzle
RUN mkdir -p /data && chown openpack3d /data
USER openpack3d
VOLUME ["/data"]
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/main.js"]
