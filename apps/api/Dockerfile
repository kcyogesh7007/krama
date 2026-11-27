# syntax=docker/dockerfile:1
#
# Krama API image. Build from the repository root (it needs the shared packages):
#
#   docker build -f apps/api/Dockerfile -t krama-api .
#
# Run migrations as a release step, then start the server:
#
#   docker run --env-file .env krama-api npx prisma migrate deploy
#   docker run --env-file .env -p 3000:3000 krama-api

FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /repo

# ---- build ---------------------------------------------------------------
FROM base AS build
# Manifests first, so the dependency layer is cached until they change.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/bs-date/package.json packages/bs-date/
# `postinstall` runs `prisma generate`, which needs the schema and config.
COPY apps/api/prisma apps/api/prisma
COPY apps/api/prisma.config.ts apps/api/
RUN pnpm install --frozen-lockfile --filter "@krama/api..."

COPY tsconfig.base.json ./
COPY packages packages
COPY apps/api apps/api
RUN pnpm --filter "@krama/api..." build

# A self-contained copy of the API with production dependencies only.
RUN pnpm --filter @krama/api deploy --prod /out

# ---- runtime -------------------------------------------------------------
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
