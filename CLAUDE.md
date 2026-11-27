# Krama: project guide for Claude and humans

Multi-tenant B2B SaaS for study-abroad consultancies in Nepal. Tracks each student case from
enquiry to departure and keeps the consultancy compliant with the July 2026 rules (written
agreement before service, bank/wallet payments only, student data reporting, complaints register).

## Commands

| Task                  | Command                                                                |
| --------------------- | ---------------------------------------------------------------------- |
| Start local services  | `docker compose up -d` (Postgres on **5433**, Redis 6379, S3 on 9000)  |
| Run everything        | `pnpm dev` (API on 3000, web on **5180**)                              |
| Demo data             | `pnpm db:seed` (builds the API, then runs `dist/seed.js` once)         |
| Browser tests         | `pnpm test:ui` (Playwright; own API on 3100, web on 5190, `krama_e2e`) |
| API image             | `docker build -f apps/api/Dockerfile -t krama-api .` (from repo root)  |
| Migrate               | `pnpm db:migrate` (creates + applies a migration from `schema.prisma`) |
| Unit tests            | `pnpm test`                                                            |
| E2E tests             | `pnpm test:e2e` (needs Docker; Testcontainers starts its own Postgres) |
| Lint / types / format | `pnpm lint`, `pnpm typecheck`, `pnpm format`                           |
| API docs              | http://localhost:3000/api/docs                                         |

Node **24.9+** is required (`.nvmrc`). Nest 12 is ESM-only, and Jest can only `require()` ESM on Node 24.9+.

## Layout

- `apps/api`: NestJS 12 modular monolith, Prisma 7, Postgres 16.
  - `src/infra/`: Prisma (tenant extension), request context, mail, storage (S3 presigning),
    PDF (pdfmake), idempotency, jobs (BullMQ; loaded only when `JOBS_ENABLED`).
  - `src/common/`: guards, decorators, error filter, validation pipe.
  - `src/modules/<domain>/`: one folder per domain (auth, users, branches...).
  - `src/generated/prisma/`: generated client (git-ignored; created by `postinstall`).
- `apps/web`: React 19 + Vite 8 + Tailwind 4 + TanStack Query + React Router 8.
  - `src/features/<domain>/`: pages and components per domain.
  - `src/components/ui/`: shared primitives (Button, Field, Modal, Empty/Loading/Error states).
- `packages/shared`: zod schemas, roles, permission matrix, money helpers, agreement text,
  starter templates/checklists. Used by both apps.
- `packages/bs-date`: Bikram Sambat conversion and fiscal year. Zero dependencies, publishable.

## Non-negotiable rules

1. **Tenant isolation.** Domain code uses `prisma.db` (scoped). It adds `organizationId` to every
   query automatically and throws if there is no tenant in the request context.
   - `prisma.unscoped` is only for auth (before the org is known), global token tables and health
     checks. Every use must be justifiable in review.
   - Use scalar FKs in `create` data (`branchId: x`, `organizationId: tenantId()`), not
     `connect`. Nested writes and `connect` bypass the extension.
   - Raw SQL (`$queryRaw`) is lint-banned outside `modules/reports`, `modules/exports` and
     `modules/health`; there you must filter by `organizationId` yourself.
   - **New model?** Add it to `TENANT_MODELS` or `GLOBAL_MODELS` in `tenant.extension.ts`.
     A unit test fails until you do.
   - Every cross-tenant path needs an e2e test in `test/tenant-isolation.e2e-spec.ts`.
2. **Branch scoping** is explicit: spread `branchScope()` into `where` for branch-level roles.
3. **RBAC:** `@RequirePermissions('x.y')` on every non-public route. The matrix lives in
   `packages/shared/src/permissions.ts` and the web app reads it too (`useCan`).
4. **Money** is integer paisa (`Int`). Never floats. Format only in the UI and PDFs
   (`formatPaisa`), parse input with `parseRupeesToPaisa` (string maths, no `* 100`).
   - Payment and refund creation go through `IdempotencyService.run()` and need an
     `Idempotency-Key` header. The web app makes one UUID per opened form.
   - No cash: every payment and refund payout has a bank/wallet reference.
   - Payments are never edited or deleted (DB trigger); mistakes are voided by the owner.
   - Concurrent money checks are serialised by taking the `Sequence` row first
     (`nextSequence` locks it until commit). Keep that order when adding checks.
5. **Audit:** mutations through `prisma.db` are audited automatically (before/after diff,
   secrets redacted). Use `AuditService.record()` for non-data events (login, export).
   Use `prisma.transaction()` so the audit row rolls back with the change.
6. **Validation:** zod schemas from `@krama/shared` on `@Body({ schema })`, `@Query({ schema })`
   and `@Param('id', { schema })`. Nest 12 validates them natively and Swagger documents them
   automatically. No class-validator.
7. **Errors:** throw `AppException(status, CODE, message, details?)`. Every error response has the
   `ApiErrorBody` shape. Codes are stable so the web app can branch on them.
8. **No PII in logs:** never log request bodies, query strings or student fields.
9. **Dates:** store UTC (`timestamptz`), display in Asia/Kathmandu (`apps/web/src/lib/format.ts`).
10. **Migrations only:** change `schema.prisma`, then run `pnpm db:migrate`. Never edit the DB by hand.
11. **i18n:** every UI string is a key in `apps/web/src/i18n/en.json`.
12. **Case stages:** only `CaseStateMachineService.transition()` changes `Case.stage`. The rules
    live in `packages/shared/src/stages.ts`. The table at the top of `stages.spec.ts` is the
    specification: change it first. **The agreement gate:** no stage after AGREEMENT (or
    CLOSED_WON) without an ACKNOWLEDGED agreement, by any route, including backward moves and reopening.
13. **Agreements freeze when sent.** DRAFT is editable; SENT can only be acknowledged or voided;
    ACKNOWLEDGED only voided; VOID is final. Postgres triggers enforce all of it, and the PDF's
    SHA-256 is stored at sending. To change anything, void and create the next version.
    Stage history (`case_stage_events`) is append-only, also by trigger.
14. **Files never pass through the API.** Uploads: presigned PUT (key chosen by the server, type
    and length signed) then `confirm`, which HEADs the object. Downloads: presigned GET.
    `StorageService` refuses any key outside `org/{currentOrg}/` and caps URLs at 10 minutes.
15. **Tokens in request bodies, not URLs** for public links (agreement acknowledgement, invites,
    portal sign-in), so they never land in access logs.
16. **Student portal auth is separate from staff auth.** Portal controllers are `@Public()` plus
    `@UseGuards(PortalGuard)`; the guard reads the `krama_portal` cookie (httpOnly, SameSite=Strict,
    path `/api/v1/portal`) and sets the context to actor STUDENT. Every portal query also filters
    by the signed-in `studentId`. Never reuse staff endpoints for students.
17. **Jobs run per tenant.** `ReminderService` loops over organisations (the one sanctioned
    cross-tenant loop) and does each one inside `requestContext.run({ organizationId })`, so the
    tenant extension scopes job queries exactly like HTTP requests. Keep rules in the service and
    the BullMQ processor thin, so tests can call the service without Redis.
18. **Exports carry personal data.** Every export goes through `ExportsService.run()`, which writes
    an `export.run` audit event (kind, format, period, row count; never the data) and sends
    `Cache-Control: no-store`. CSV cells starting with `= + - @` are neutralised (CSV injection);
    money stays in paisa until the writer (`money()` cells). The complaints register is never
    deleted and the original complaint text never changes (DB trigger).
19. **Reports go through `prisma.db`** (groupBy/aggregates, monthly bucketing in JS by BS month),
    not raw SQL, so tenant and branch scoping stay automatic. Periods are a BS fiscal year or a
    from/to range, resolved by `resolvePeriod()` into Nepal-midnight instants.

## Gotchas learned the hard way

- **Prisma queries are lazy.** `requestContext.run(ctx, () => db.x.findMany())` works only
  because `run`/`with` start returned promises inside the context. Keep that behaviour.
- `ConfigModule` validates env when `AppModule` is _imported_, so e2e env vars are set in
  `test/helpers/env-setup.ts` (Jest `setupFiles`), not in the test body.
- MinIO no longer publishes Docker images, so local S3 is **SeaweedFS** (`infra/seaweedfs/s3.json`).
- Ports: Postgres is mapped to **5433** and the web app runs on **5180**, to avoid clashing with
  a native Postgres and other Vite apps on this machine.
- The refresh cookie is `SameSite=Lax`, path `/api/v1/auth`. That only works if the web app
  reaches the API on the same site: Vite proxy in dev, Vercel rewrite in production.
- Refresh tokens rotate, and reuse revokes the whole family. The web client must keep refresh
  single-flight (`refreshSession()` in `apps/web/src/lib/api.ts`).
- **Turborepo strict env mode crashes native modules on Windows** (exit `0xC0000409`). The `dev`
  and `test:e2e` tasks use `passThroughEnv: ["*"]`; keep it if you add similar tasks.
- Inside an interactive transaction, never `.catch()` a failed query and carry on: Postgres aborts
  the transaction. Use `updateMany` (returns a count) for "update if it matches".
- React Compiler lint forbids `Date.now()` during render: use `useNow()` (`apps/web/src/lib/use-now.ts`).
- Shell heredocs mangle non-ASCII (box-drawing comments) and nested quotes on this machine.
  Edit source files with the editor tools, not `sed`/`node -e`.
- Hand-written SQL (partial unique index, triggers, CHECKs) lives at the bottom of the
  `pipeline_and_agreements` migration. Prisma doesn't know about it, so don't "fix" drift by dropping it.
- SeaweedFS grows volumes 7 at a time; `-volume.max` below that means every upload fails with
  "No writable volumes" (500 InternalError from S3). docker-compose uses 16.
- pdfmake checks font names against its local-file policy: the policy allows exactly the four
  built-in Helvetica names and nothing else. Don't loosen it (documents contain user text).
- The AWS SDK adds CRC32 checksums by default; `requestChecksumCalculation: 'WHEN_REQUIRED'` keeps
  presigned browser PUTs and R2/SeaweedFS working.
- A DB trigger/CHECK violation surfaces as Prisma P2039 with
  `meta.driverAdapterError.cause.originalCode === '23514'`; the filter maps it to 409 INTEGRITY_RULE.
- e2e tests use `STORAGE_DRIVER=memory` (`t.storage.simulateUpload` stands in for the browser PUT).
  The real S3 signer is covered by `storage.service.spec.ts` (offline).
- e2e test files run one at a time, each in a fresh Jest worker (`workerIdleMemoryLimit: '1MB'`).
  With `--runInBand`, loading argon2 into a second file's VM context crashed Node on Windows
  (0xC0000409), more often as files were added. Don't go back to `--runInBand`.
- e2e files share one database: assert on your own organisation's rows/emails, not on totals.
- Portal magic links are capped at 5 per student per hour (silently). Tests reset them with
  `portalToken.deleteMany` before signing in.
- `ConditionalModule.registerWhen(JobsModule, ...)` reads `process.env` directly; e2e sets
  `JOBS_ENABLED=false` in `env-setup.ts`.
- Writing `﻿` through the editor tools can store a literal BOM character, which ESLint
  rejects (`no-irregular-whitespace`). Check with `node` and keep the escape sequence.
- The Reports page is lazy-loaded (`lazy` route) so recharts stays out of the main bundle.
- **Never call `queryClient.clear()` when there was no session to begin with.** On first load it
  cancelled the public pages' queries (enquiry form, agreement link) and left them on "Loading…".
  Only an actual sign-out clears the cache (`lib/auth.tsx`).
- Dates picked in forms go through `instantForNepalDate()`: "today" means now. Sending noon made
  morning payments look like they were in the future (the API refuses those).
- The Prisma generator pins `importFileExtension = "js"`. Without it, the Docker build (which runs
  `prisma generate` before tsconfig is copied) emitted `./x.ts` imports that crash at runtime.
- The seed (`src/seed.ts`) uses the real services inside `requestContext.run`, so it obeys every
  rule. Backdating timestamps for demo history uses `prisma.unscoped` on purpose (no audit noise).
- Rate limits are read per request from `process.env.RATE_LIMIT_ENABLED` so one e2e file can turn
  them on. Production refuses `false`.
- Playwright reads emails from the `file` mail driver (`apps/web/e2e/.mail`). Setup that isn't
  under test goes through the API (`e2e/helpers.ts`); the flows under test go through the UI.
- Known noise: pg 8.23 prints a `client.query() when the client is already executing` deprecation
  warning from inside Prisma's adapter. It's harmless until pg 9.

## Decisions log

| Date       | Decision                                                           | Why                                                                            |
| ---------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| 2026-11-25 | NestJS 12, Prisma 7.10, TypeScript 6.0 (not 7)                     | Latest stable; TS 7 native compiler not yet supported by Nest CLI/ts-jest      |
| 2026-11-25 | zod (Standard Schema) instead of class-validator                   | Nest 12 + Swagger 12 support it natively; one schema shared with the web forms |
| 2026-11-25 | AsyncLocalStorage request context + Prisma `$extends` for tenancy  | No request-scoped providers; works in jobs and tests too                       |
| 2026-11-25 | Audit via the Prisma extension, not an HTTP interceptor            | Only the data layer sees the "before" state for diffs                          |
| 2026-11-25 | SeaweedFS for local S3                                             | MinIO images discontinued                                                      |
| 2026-11-26 | Node 24 LTS                                                        | Required by Jest for Nest 12's ESM packages                                    |
| 2026-11-26 | Logout is public (cookie-only)                                     | An expired access token must not prevent signing out                           |
| 2026-11-26 | Agreement tables created in Phase 2 (builder/PDF in Phase 3)       | The stage gate must check real data, not a stub                                |
| 2026-11-26 | Transition rules as a pure function in `packages/shared`           | One definition; the stepper can explain blocks without a round trip            |
| 2026-11-26 | Counsellors see their whole branch but edit only their own cases   | Approved default for open question 3                                           |
| 2026-11-26 | Case numbers `C-00001` per organisation (Sequence table)           | Gapless, transactional; receipts will reuse the same mechanism                 |
| 2026-11-26 | Honeypot submissions get a fake 201                                | A 400 would teach bots which field to leave empty                              |
| 2026-11-26 | pdfmake with built-in Helvetica, English documents                 | Pure JS, no font files or Chromium; Devanagari needs Puppeteer later           |
| 2026-11-26 | Student acknowledges via emailed single-use link (14 days)         | Phase 4 portal reuses `acknowledgeAsStudent`; typed name + IP/UA as evidence   |
| 2026-11-26 | Payments need an ACKNOWLEDGED agreement and can't exceed its fees  | Fees may only be taken under a written agreement                               |
| 2026-11-26 | Refund approval needs a second person (owner exempt)               | Separation of duties; small offices are often owner-run                        |
| 2026-11-26 | Sending an agreement needs the MoEST registration number           | The rules require agreements to state the agency's registration details        |
| 2026-11-26 | BS calendar table covers 2070-2085 only                            | Month lengths must come from the official calendar; a test warns a year ahead  |
| 2026-11-26 | Portal: magic link (15 min) -> DB-backed cookie session (30 days)  | No passwords for students; revocable; SameSite=Strict blocks CSRF              |
| 2026-11-26 | One portal session per organisation, even for a shared email       | A student at two consultancies must never see both in one place                |
| 2026-11-26 | Reminders: hourly scan + 07:00 Nepal digest, deduped per user/key  | In-app bell stays fresh; one email a day; re-scans never duplicate             |
| 2026-11-26 | Case reminders go to the counsellor, else the branch managers      | Someone always owns it; owners get dashboards instead (Phase 5)                |
| 2026-11-26 | recharts for the dashboard (approved), lazy-loaded                 | Accessible SVG charts; ~120 KB gzipped only on /reports                        |
| 2026-11-26 | Reports by BS fiscal year (Shrawan-Asar) or custom dates           | Ministry reporting uses the fiscal year; custom ranges for everything else     |
| 2026-11-26 | Complaint numbers `CMP-{BS FY}-{0001}` per organisation            | Gapless per year via Sequence, like receipts                                   |
| 2026-11-26 | Student data export includes passport numbers                      | Likely required for ministry reporting; exports are permissioned and audited   |
| 2026-11-27 | Demo seed through the real services, not SQL                       | Demo data obeys triggers, sequences and the agreement gate                     |
| 2026-11-27 | Playwright runs its own API/web/database, not the dev servers      | Tests never touch dev data; CI uses the same config                            |
| 2026-11-27 | `effect`/`uuid` audit findings left open (transitive, unreachable) | Overrides change dependencies: needs the owner's approval (docs/security.md)   |

## Plan status

- [x] Phase 1: Foundations
- [x] Phase 2: Enquiries, students, cases, state machine + agreement gate, stage stepper
- [x] Phase 3: Agreements + PDF, payments/receipts/refunds (idempotency), documents (presigned)
- [x] Phase 4: Student portal (magic link), BullMQ reminders + digest
- [x] Phase 5: Dashboard, CSV/XLSX exports, complaints, audit viewer
- [x] Phase 6: Playwright, rate-limit tests, seed, Dockerfile, deploy docs
