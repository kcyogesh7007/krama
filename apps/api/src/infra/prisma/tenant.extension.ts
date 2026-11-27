/* eslint-disable @typescript-eslint/no-explicit-any -- Prisma's $allOperations hands us untyped args. */
import { Prisma, type PrismaClient } from '../../generated/prisma/client';
import { requestContext, type RequestContext } from '../context/request-context';

/**
 * Tenant isolation + automatic audit logging, applied to every query made through
 * `PrismaService.db`. This is the main defence against cross-tenant leaks, so keep it boring.
 *
 * What it does, per query on a tenant model:
 *  - reads/updates/deletes: AND `organizationId = <current org>` into `where`
 *  - creates: stamp `organizationId`; throw if the caller passed a different one
 *  - mutations: write an AuditLog row with a before/after diff of changed fields
 *  - no org in the request context: throw (fail closed)
 *
 * What it does NOT cover (see CLAUDE.md "Tenant isolation"):
 *  - nested writes / `connect` to another model: look the parent up through `db` first
 *  - $queryRaw: only allowed in reports/exports, and those take orgId explicitly
 *  - relation-style create input (`organization: { connect }`): use scalar FKs instead
 */

/** Models with an `organizationId` column. tenant.extension.spec.ts checks this against schema.prisma. */
export const TENANT_MODELS: ReadonlySet<string> = new Set([
  'Branch',
  'User',
  'Invite',
  'AuditLog',
  'Student',
  'Enquiry',
  'EnquiryFollowUp',
  'Case',
  'CaseStageEvent',
  'Sequence',
  'AgreementTemplate',
  'Agreement',
  'AgreementFeeItem',
  'Payment',
  'Refund',
  'IdempotencyKey',
  'ChecklistTemplate',
  'ChecklistTemplateItem',
  'DocumentRequirement',
  'Document',
  'PortalToken',
  'PortalSession',
  'Notification',
  'Complaint',
]);

/**
 * Tenant-scoped but not audited: the audit log itself, counters (noise), the stage history
 * (already a history; the stage change is audited on Case as `case.update`) and stored
 * idempotency responses (copies of responses to requests that are audited themselves).
 */
const UNAUDITED_MODELS: ReadonlySet<string> = new Set([
  'AuditLog',
  'Sequence',
  'CaseStageEvent',
  'IdempotencyKey',
  // Portal sign-in rows (sign-ins are audited as events instead) and notifications (derived data).
  'PortalToken',
  'PortalSession',
  'Notification',
]);

/** Models without tenant data (auth tokens). Passed through untouched and not audited. */
export const GLOBAL_MODELS: ReadonlySet<string> = new Set(['RefreshToken', 'PasswordResetToken']);

/** Never written to the audit log in clear. */
const SECRET_FIELDS = new Set(['passwordHash', 'tokenHash', 'ackTokenHash']);
/** Noise in diffs. */
const IGNORED_DIFF_FIELDS = new Set(['updatedAt']);

const WHERE_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);
const MUTATION_OPS = new Set([
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
  'delete',
  'deleteMany',
]);

export class TenantIsolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantIsolationError';
  }
}

export function createScopedClient(base: PrismaClient) {
  return base.$extends(
    Prisma.defineExtension({
      name: 'tenant-isolation',
      query: {
        $allModels: {
          async $allOperations({ model, operation, args, query }) {
            if (GLOBAL_MODELS.has(model)) return query(args);

            const ctx = requestContext.get();
            const orgId = ctx?.organizationId;
            if (!ctx || !orgId) {
              throw new TenantIsolationError(`${model}.${operation} ran without a tenant context`);
            }

            const scoped = scopeArgs(model, operation, (args ?? {}) as any, orgId);
            if (!MUTATION_OPS.has(operation) || UNAUDITED_MODELS.has(model)) return query(scoped);
            return runWithAudit(base, ctx, orgId, model, operation, scoped, query);
          },
        },
      },
    }),
  );
}

export type ScopedClient = ReturnType<typeof createScopedClient>;
/** The client you get inside `PrismaService.transaction(tx => ...)`. */
export type ScopedTx = Omit<
  ScopedClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'
>;

// ───────────── scoping ─────────────

function tenantKey(model: string): 'id' | 'organizationId' {
  // An organisation "belongs to itself": scope it by its own id.
  return model === 'Organization' ? 'id' : 'organizationId';
}

function stamp(model: string, data: any, orgId: string): any {
  const key = tenantKey(model);
  if (data?.[key] !== undefined && data[key] !== orgId) {
    throw new TenantIsolationError(`Refusing to write ${model} into another organisation`);
  }
  return { ...data, [key]: orgId };
}

function assertNotMovingTenant(model: string, data: any, orgId: string) {
  const key = tenantKey(model);
  if (data?.[key] !== undefined && data[key] !== orgId) {
    throw new TenantIsolationError(`Refusing to move ${model} to another organisation`);
  }
}

export function scopeArgs(model: string, operation: string, args: any, orgId: string): any {
  if (!TENANT_MODELS.has(model) && model !== 'Organization') {
    // A model we don't know about must be classified before it can be queried.
    throw new TenantIsolationError(
      `${model} is not classified as tenant or global. Add it to TENANT_MODELS or GLOBAL_MODELS.`,
    );
  }
  const key = tenantKey(model);
  const out = { ...args };

  if (WHERE_OPS.has(operation)) {
    const where = out.where ?? {};
    if (key === 'organizationId' && where[key] !== undefined && where[key] !== orgId) {
      // User input never sets organizationId, so this can only be a code bug. Fail loudly.
      throw new TenantIsolationError(`${model}.${operation} asked for another organisation's data`);
    }
    // For Organization, an `id` filter for another org simply matches nothing.
    out.where =
      key === 'id' && where.id !== undefined && where.id !== orgId
        ? { ...where, AND: [{ id: orgId }] }
        : { ...where, [key]: orgId };
  }

  switch (operation) {
    case 'create':
      out.data = stamp(model, out.data, orgId);
      break;
    case 'createMany':
    case 'createManyAndReturn':
      out.data = Array.isArray(out.data)
        ? out.data.map((d: any) => stamp(model, d, orgId))
        : stamp(model, out.data, orgId);
      break;
    case 'upsert':
      out.create = stamp(model, out.create, orgId);
      assertNotMovingTenant(model, out.update, orgId);
      break;
    case 'update':
    case 'updateMany':
    case 'updateManyAndReturn':
      assertNotMovingTenant(model, out.data, orgId);
      break;
  }
  return out;
}

// ───────────── audit ─────────────

function delegateOf(client: any, model: string) {
  return client[model.charAt(0).toLowerCase() + model.slice(1)];
}

async function runWithAudit(
  base: PrismaClient,
  ctx: RequestContext,
  orgId: string,
  model: string,
  operation: string,
  args: any,
  query: (args: any) => Promise<any>,
) {
  // Inside PrismaService.transaction() we read and write through the transaction client,
  // so the audit row commits or rolls back together with the change.
  const client = (ctx.tx ?? base) as any;
  const delegate = delegateOf(client, model);

  let before: any[] = [];
  if (operation === 'update' || operation === 'delete' || operation === 'upsert') {
    const row = await delegate.findFirst({ where: args.where });
    before = row ? [row] : [];
  } else if (
    operation === 'updateMany' ||
    operation === 'updateManyAndReturn' ||
    operation === 'deleteMany'
  ) {
    before = await delegate.findMany({ where: args.where });
  }

  const result = await query(args);

  let after: any[] = [];
  if (operation === 'create' || operation === 'update' || operation === 'upsert') {
    after = [result];
  } else if (operation === 'createManyAndReturn' || operation === 'updateManyAndReturn') {
    after = result;
  } else if (operation === 'updateMany' && before.length) {
    after = await delegate.findMany({ where: { id: { in: before.map((b) => b.id) } } });
  }

  const entries = buildEntries(model, operation, before, after, result);
  if (entries.length) {
    await delegateOf(client, 'AuditLog').createMany({
      data: entries.map((e) => ({
        ...e,
        organizationId: orgId,
        actorType: ctx.actorType,
        actorUserId: ctx.userId ?? null,
        actorStudentId: ctx.studentId ?? null,
        ip: ctx.ip ?? null,
        userAgent: ctx.userAgent ?? null,
        requestId: ctx.requestId ?? null,
      })),
    });
  }
  return result;
}

interface AuditEntry {
  action: string;
  entityType: string;
  entityId: string | null;
  before: any;
  after: any;
}

function buildEntries(
  model: string,
  operation: string,
  before: any[],
  after: any[],
  result: any,
): AuditEntry[] {
  const entityType = model;
  const prefix = model.charAt(0).toLowerCase() + model.slice(1);

  if (operation === 'createMany') {
    // No rows returned, so record the count only.
    return [
      {
        action: `${prefix}.create_many`,
        entityType,
        entityId: null,
        before: null,
        after: { count: result?.count ?? 0 },
      },
    ];
  }
  if (operation === 'delete' || operation === 'deleteMany') {
    return before.map((row) => ({
      action: `${prefix}.delete`,
      entityType,
      entityId: row.id ?? null,
      before: toJson(sanitize(row)),
      after: null,
    }));
  }
  if (
    operation === 'create' ||
    operation === 'createManyAndReturn' ||
    (operation === 'upsert' && !before.length)
  ) {
    return after.map((row) => ({
      action: `${prefix}.create`,
      entityType,
      entityId: row.id ?? null,
      before: null,
      after: toJson(sanitize(row)),
    }));
  }
  // update / updateMany / upsert-that-updated
  const beforeById = new Map(before.map((b) => [b.id, b]));
  return after.flatMap((row) => {
    const d = diff(beforeById.get(row.id) ?? {}, row);
    if (!d) return [];
    return [
      {
        action: `${prefix}.update`,
        entityType,
        entityId: row.id ?? null,
        before: d.before,
        after: d.after,
      },
    ];
  });
}

function sanitize(row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(row ?? {})) {
    if (IGNORED_DIFF_FIELDS.has(k)) continue;
    out[k] = SECRET_FIELDS.has(k) ? '[redacted]' : v;
  }
  return out;
}

/** Changed fields only. Returns null when nothing meaningful changed. */
export function diff(before: Record<string, any>, after: Record<string, any>) {
  const b: Record<string, any> = {};
  const a: Record<string, any> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (IGNORED_DIFF_FIELDS.has(key)) continue;
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    b[key] = SECRET_FIELDS.has(key) ? '[redacted]' : before[key];
    a[key] = SECRET_FIELDS.has(key) ? '[redacted]' : after[key];
  }
  return Object.keys(a).length ? { before: toJson(b), after: toJson(a) } : null;
}

/** Dates and other non-JSON values -> plain JSON for the Json column. */
function toJson(value: unknown) {
  return JSON.parse(JSON.stringify(value));
}
