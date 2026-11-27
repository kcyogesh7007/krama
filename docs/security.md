# Security review checklist

Reviewed 2026-11-27 (end of Phase 6). Each line says what protects it and what proves it.
Re-check before each release; tick the "manual" items by hand.

## Tenancy and access

| Control                                              | How                                                                                       | Proof                                                             |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| One organisation can't read or change another's data | Prisma tenant extension adds `organizationId` to every query; fails closed with no tenant | `tenant-isolation.e2e-spec.ts` (HTTP and data layer, all domains) |
| Branch staff see only their branch                   | `branchScope()` on every branch-level query                                               | tenant-isolation "branch scoping"; documents/payments specs       |
| Every staff route needs a permission                 | `@RequirePermissions` + `AccessGuard`, matrix in `packages/shared`                        | role tests in each e2e spec (403s)                                |
| Students see only their own cases                    | Separate portal cookie, `PortalGuard`, every query filters by `studentId`                 | `portal.e2e-spec.ts` (other student, other consultancy)           |
| Staff and student credentials can't be swapped       | Different mechanisms (Bearer JWT vs portal cookie) and guards                             | portal spec "keeps staff and student credentials apart"           |
| Raw SQL can't skip tenancy                           | ESLint bans `$queryRaw` outside reports/exports/health (none used today)                  | `pnpm lint`                                                       |

## Authentication

| Control                              | How                                                                                                                    | Proof                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Passwords                            | argon2id; 10+ characters; dummy hash on unknown emails (timing)                                                        | `auth.e2e-spec.ts`                                   |
| Sessions                             | 15-minute JWT in memory; refresh token rotated, hashed, httpOnly cookie on `/api/v1/auth`; reuse revokes the family    | auth spec "reuse detection"                          |
| Portal                               | Single-use 15-minute magic links (max 5/hour/student), DB session cookie, SameSite=Strict, revocable                   | portal spec                                          |
| Brute force                          | Per-IP limits: login 10/min, forgot-password 5/min, portal link 5/min, public form 5/min, agreement acknowledge 10/min | `rate-limits.e2e-spec.ts`                            |
| Tokens never in URLs the server logs | Links put the token in the page URL, but the page POSTs it in the body                                                 | code review: `public/agreements/*`, `portal/session` |

## Data protection

| Control                | How                                                                                                                            | Proof                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| No student PII in logs | pino logs method/path/status only; no bodies or query strings; secrets redacted                                                | `config/logger.ts`; manual log check below                    |
| Audit trail            | Every data change (before/after, secrets redacted), sign-ins and exports                                                       | reports spec "audit log viewer"                               |
| Exports                | Permission `export.run`, audited, `Cache-Control: no-store`, CSV injection neutralised                                         | `table-writer.spec.ts`, reports spec                          |
| Files                  | Private bucket; presigned URLs max 10 min; server-chosen keys under `org/{id}/`; type and size signed and re-checked with HEAD | `storage.service.spec.ts`, documents spec, live S3 smoke test |
| Money integrity        | Integer paisa; idempotency keys; DB triggers stop edits/deletes of payments, refunds, acknowledged agreements and complaints   | payments, agreements and reports specs                        |

## Transport and browser

| Control                  | How                                                                                                           | Proof                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Security headers (API)   | helmet                                                                                                        | manual: `curl -I` the API |
| Security headers (web)   | `vercel.json`: HSTS, nosniff, referrer policy, `frame-ancestors 'none'` (except the embeddable `/f/...` form) | manual after deploy       |
| CORS                     | Allowlist from `CORS_ORIGINS`, credentials only for listed origins                                            | `configure-app.ts`        |
| CSRF                     | Staff API uses Bearer tokens (not cookies); cookie routes are SameSite (Lax/Strict) and need JSON bodies      | design                    |
| Unsafe production config | Env validation refuses console/file mail, memory storage, rate limits off, short JWT secret                   | `config/env.ts`           |

## Dependencies (`pnpm audit --prod`, 2026-11-27)

| Advisory                             | Path                     | Assessment                                                                                                                                                           |
| ------------------------------------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| effect <=3.22.0 ReDoS (high)         | prisma CLI config loader | Runs only for CLI commands (migrations) with our own config file; not reachable from requests. Fix: pnpm override to `effect@>=3.22.1` or a Prisma update. **Open.** |
| uuid <11.1.1 bounds check (moderate) | exceljs                  | Only affects uuid v3/v5/v6 with a caller-supplied buffer; exceljs uses v4. Fix: pnpm override or exceljs update. **Open.**                                           |

## Manual checks before go-live

- [ ] Run the API with `LOG_LEVEL=info`, click through a case, and grep the log for a student's
      name, phone and passport number: there must be no matches.
- [ ] `curl -I https://<api>/api/v1/health` shows helmet headers; the web app shows the
      `vercel.json` headers.
- [ ] R2 bucket is private; a URL older than 10 minutes returns 403.
- [ ] Only one API instance has `JOBS_ENABLED=true`.
- [ ] Database backups are on and one restore has been tested (see `deploy.md`).
- [ ] A lawyer has reviewed the agreement template and refund policy wording.
- [ ] The student data export's columns match what the ministry asks for.

## Known limits (accepted for the MVP)

- Access tokens stay valid for up to 15 minutes after a user is disabled (refresh is revoked at once).
- Passport numbers are stored in plain text in the database (encrypted at rest by the provider).
  Field-level encryption is a possible later step.
- A click-through acknowledgement may not count as a legal signature; the signed-paper-copy
  option exists for that. Get legal advice.
