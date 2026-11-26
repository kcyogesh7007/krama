# Krama: project guide for Claude and humans

Multi-tenant B2B SaaS for study-abroad consultancies in Nepal. Tracks each student case from
enquiry to departure and keeps the consultancy compliant with the July 2026 rules (written
agreement before service, bank/wallet payments only, student data reporting, complaints register).

## Commands

| Task                  | Command                                                                |
| --------------------- | ---------------------------------------------------------------------- |
| Start local services  | `docker compose up -d` (Postgres on **5433**, Redis 6379, S3 on 9000)  |
| Run everything        | `pnpm dev` (API on 3000, web on **5180**)                              |
| Migrate               | `pnpm db:migrate` (creates + applies a migration from `schema.prisma`) |
| Unit tests            | `pnpm test`                                                            |
| E2E tests             | `pnpm test:e2e` (needs Docker; Testcontainers starts its own Postgres) |
| Lint / types / format | `pnpm lint`, `pnpm typecheck`, `pnpm format`                           |
| API docs              | http://localhost:3000/api/docs                                         |

Node **24.9+** is required (`.nvmrc`). Nest 12 is ESM-only, and Jest can only `require()` ESM on Node 24.9+.

## Layout

- `apps/api`: NestJS 12 modular monolith, Prisma 7, Postgres 16.
  - `src/infra/`: Prisma (tenant extension), request context, mail.
  - `src/common/`: guards, decorators, error filter, validation pipe.
  - `src/modules/<domain>/`: one folder per domain (auth, users, branches...).
  - `src/generated/prisma/`: generated client (git-ignored; created by `postinstall`).
- `apps/web`: React 19 + Vite 8 + Tailwind 4 + TanStack Query + React Router 8.
  - `src/features/<domain>/`: pages and components per domain.
  - `src/components/ui/`: shared primitives (Button, Field, Modal, Empty/Loading/Error states).
- `packages/shared`: zod schemas, roles, permission matrix, shared types. Used by both apps.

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
4. **Money** is integer paisa (`Int`). Never floats. Format only in the UI.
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
13. **Acknowledged agreements are immutable.** A Postgres trigger enforces this; the only allowed
    change is voiding. Stage history (`case_stage_events`) is append-only, also by trigger.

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
- Known noise: pg 8.23 prints a `client.query() when the client is already executing` deprecation
  warning from inside Prisma's adapter. It's harmless until pg 9.

## Decisions log

| Date       | Decision                                                          | Why                                                                            |
| ---------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 2026-11-25 | NestJS 12, Prisma 7.10, TypeScript 6.0 (not 7)                    | Latest stable; TS 7 native compiler not yet supported by Nest CLI/ts-jest      |
| 2026-11-25 | zod (Standard Schema) instead of class-validator                  | Nest 12 + Swagger 12 support it natively; one schema shared with the web forms |
| 2026-11-25 | AsyncLocalStorage request context + Prisma `$extends` for tenancy | No request-scoped providers; works in jobs and tests too                       |
| 2026-11-25 | Audit via the Prisma extension, not an HTTP interceptor           | Only the data layer sees the "before" state for diffs                          |
| 2026-11-25 | SeaweedFS for local S3                                            | MinIO images discontinued                                                      |
| 2026-11-26 | Node 24 LTS                                                       | Required by Jest for Nest 12's ESM packages                                    |
| 2026-11-26 | Logout is public (cookie-only)                                    | An expired access token must not prevent signing out                           |
| 2026-11-26 | Agreement tables created in Phase 2 (builder/PDF in Phase 3)      | The stage gate must check real data, not a stub                                |
| 2026-11-26 | Transition rules as a pure function in `packages/shared`          | One definition; the stepper can explain blocks without a round trip            |
| 2026-11-26 | Counsellors see their whole branch but edit only their own cases  | Approved default for open question 3                                           |
| 2026-11-26 | Case numbers `C-00001` per organisation (Sequence table)          | Gapless, transactional; receipts will reuse the same mechanism                 |
| 2026-11-26 | Honeypot submissions get a fake 201                               | A 400 would teach bots which field to leave empty                              |

## Plan status

- [x] Phase 1: Foundations
- [x] Phase 2: Enquiries, students, cases, state machine + agreement gate, stage stepper
- [ ] Phase 3: Agreements + PDF, payments/receipts/refunds (idempotency), documents (presigned)
- [ ] Phase 4: Student portal (magic link), BullMQ reminders + digest
- [ ] Phase 5: Dashboard, CSV/XLSX exports, complaints, audit viewer
- [ ] Phase 6: Playwright, rate-limit tests, seed, Dockerfile, deploy docs
