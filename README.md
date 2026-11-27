# Krama

**Every student. Every step.**

Student operations for study-abroad consultancies in Nepal, from first enquiry to departure,
built around the July 2026 consultancy rules: written agreements before service,
bank/wallet-only payments, student data reporting and a complaints register.

> Status: **MVP complete (Phases 1–6).** Auth, organisations, branches, staff, tenant isolation,
> permissions and audit log; enquiries (with a public website form), students, cases and the stage
> stepper with the agreement gate; agreement templates, PDF agreements and student
> acknowledgement; payments ledger with receipts and refunds; document checklists and uploads;
> the student portal (magic-link sign-in) and reminders with a daily email digest; the owner
> dashboard, CSV/XLSX compliance exports, the complaints register and the audit log viewer.
> Browser tests, rate-limit tests, demo seed data, a Dockerfile and deploy docs are in place.
> See [CLAUDE.md](CLAUDE.md#plan-status).

## Quick start (about 15 minutes, mostly `pnpm install`)

You need **Node 24.9+**, **pnpm 9** (`corepack enable pnpm`) and **Docker Desktop** running.

```bash
# 1. Install (also generates the Prisma client)
pnpm install

# 2. Local Postgres, Redis and S3
docker compose up -d

# 3. Environment
cp apps/api/.env.example apps/api/.env
# then set JWT_ACCESS_SECRET (the file shows a one-line command that generates one)

# 4. Database (and optional demo data)
pnpm db:migrate
pnpm db:seed

# 5. Run the API and web app
pnpm dev
```

Open http://localhost:5180. With the demo data, sign in as `sita@himalayan-pathways.example`
(password `krama-demo-2026`; other roles: `ramesh`, `nisha`, `anil`, `gita`, `hari` at the same
domain), or create your own consultancy at `/signup`. Students sign in at
http://localhost:5180/portal/login (or use "Invite to student portal" on their page). Emails (invitations, password resets) are
printed in the API terminal in development, so you can click their links.

| What               | Where                                      |
| ------------------ | ------------------------------------------ |
| Web app            | http://localhost:5180                      |
| API                | http://localhost:3000/api/v1               |
| API docs (Swagger) | http://localhost:3000/api/docs             |
| Postgres           | `localhost:5433`, user/password/db `krama` |

## Scripts

| Command                                        | What it does                                                          |
| ---------------------------------------------- | --------------------------------------------------------------------- |
| `pnpm dev`                                     | API (watch), web (Vite) and shared package (watch)                    |
| `pnpm build`                                   | Production builds of everything                                       |
| `pnpm lint` / `pnpm typecheck` / `pnpm format` | Code quality                                                          |
| `pnpm test`                                    | Unit tests                                                            |
| `pnpm test:e2e`                                | API end-to-end tests against a throwaway Postgres (Docker required)   |
| `pnpm db:migrate`                              | Create/apply migrations after editing `apps/api/prisma/schema.prisma` |
| `pnpm db:studio`                               | Browse the database                                                   |
| `pnpm db:seed`                                 | Demo consultancy (see below). Never on production                     |
| `pnpm test:ui`                                 | Playwright browser tests (needs `docker compose up -d`; own database) |

## Environment variables (`apps/api/.env`)

| Variable                 | Required      | Default                        | Notes                                                                             |
| ------------------------ | ------------- | ------------------------------ | --------------------------------------------------------------------------------- |
| `DATABASE_URL`           | yes           |                                | Postgres connection string                                                        |
| `JWT_ACCESS_SECRET`      | yes           |                                | At least 32 random characters                                                     |
| `JWT_ACCESS_TTL_SECONDS` |               | `900`                          | Access token lifetime                                                             |
| `REFRESH_TOKEN_TTL_DAYS` |               | `30`                           | Refresh cookie lifetime                                                           |
| `COOKIE_SECURE`          |               | `true` in production           | Must be true over HTTPS                                                           |
| `CORS_ORIGINS`           |               | `http://localhost:5180`        | Comma-separated                                                                   |
| `WEB_APP_URL`            |               | `http://localhost:5180`        | Used in email links                                                               |
| `MAIL_DRIVER`            |               | `console`                      | `console` (dev), `resend` (production), `memory` (tests)                          |
| `MAIL_FROM`              |               | `Krama <no-reply@krama.local>` |                                                                                   |
| `RESEND_API_KEY`         | with `resend` |                                |                                                                                   |
| `STORAGE_DRIVER`         |               | `s3`                           | `s3` (SeaweedFS locally, R2 in production), `memory` (tests)                      |
| `S3_ENDPOINT`            |               |                                | `http://localhost:9000` locally; R2: `https://<account>.r2.cloudflarestorage.com` |
| `S3_REGION`              |               | `us-east-1`                    | `auto` for R2                                                                     |
| `S3_BUCKET`              |               | `krama`                        |                                                                                   |
| `S3_ACCESS_KEY_ID`       | with `s3`     |                                | Local: see `infra/seaweedfs/s3.json`                                              |
| `S3_SECRET_ACCESS_KEY`   | with `s3`     |                                |                                                                                   |
| `S3_FORCE_PATH_STYLE`    |               | `true`                         |                                                                                   |
| `S3_CREATE_BUCKET`       |               | `false`                        | `true` locally to create the bucket on startup                                    |
| `REDIS_URL`              |               | `redis://localhost:6379`       | BullMQ (reminders, daily digest)                                                  |
| `JOBS_ENABLED`           |               | `true`                         | Run scheduled jobs in this process; `false` on extra replicas and in tests        |
| `PORTAL_SESSION_DAYS`    |               | `30`                           | How long students stay signed in to the portal                                    |
| `TRUST_PROXY`            |               | `0`                            | Set `1` behind Railway/Render/Fly                                                 |
| `LOG_LEVEL`              |               | `info`                         |                                                                                   |

The API refuses to start if any of these are invalid and lists which ones (never their values).

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    W[React app<br/>Vite · TanStack Query]
  end
  subgraph API[NestJS API]
    MW[Request context<br/>AsyncLocalStorage] --> G[Guards<br/>throttle → JWT → permissions]
    G --> C[Controllers<br/>zod validation]
    C --> S[Services]
    S --> P[Prisma tenant extension<br/>organizationId on every query<br/>+ automatic audit log]
  end
  W -- "/api (same-site)<br/>Bearer access token<br/>httpOnly refresh cookie" --> MW
  P --> DB[(Postgres 16)]
  S --> M[Mail adapter<br/>console · Resend]
  S --> PDF[PDF<br/>pdfmake]
  S --> S3[(S3 / R2)]
  W -- "presigned PUT/GET<br/>(max 10 min)" --> S3
  S --> R[(Redis<br/>BullMQ jobs)]
  ST[Student portal<br/>/portal] -- "httpOnly cookie" --> MW
```

- **Tenancy:** every row has `organizationId`. A Prisma client extension adds it to every query
  from the request context, and throws if there's none. Cross-tenant access is covered by e2e
  tests (`apps/api/test/tenant-isolation.e2e-spec.ts`).
- **Auth:** 15-minute JWT access tokens kept in memory, plus rotating refresh tokens in an
  httpOnly cookie, stored hashed, with reuse detection.
- **Shared contracts:** zod schemas in `packages/shared` validate web forms and API requests,
  and generate the Swagger docs.

More detail and conventions: [CLAUDE.md](CLAUDE.md).

## Deployment

Web on Vercel, API on Railway or Render (Docker: `apps/api/Dockerfile`), Postgres on Neon,
files on Cloudflare R2, email through Resend. Step-by-step guide, backups and restore:
[docs/deploy.md](docs/deploy.md). Security review checklist: [docs/security.md](docs/security.md).
