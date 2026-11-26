import { AsyncLocalStorage } from 'node:async_hooks';
import type { Role } from '@krama/shared';
import type { ActorType } from '../../generated/prisma/client';

/**
 * Per-request state, available anywhere in the call chain without passing it around.
 * Set up by RequestContextMiddleware, filled in by JwtAuthGuard once the user is known.
 *
 * Why AsyncLocalStorage instead of REQUEST-scoped providers: request scope makes every
 * dependent provider request-scoped too (slow, and awkward in jobs/tests). ALS is built into Node.
 */
export interface RequestContext {
  requestId?: string;
  ip?: string;
  userAgent?: string;
  actorType: ActorType;
  userId?: string;
  studentId?: string;
  organizationId?: string;
  role?: Role;
  branchId?: string | null;
  /**
   * The interactive-transaction client, while inside PrismaService.transaction().
   * The tenant extension writes audit rows through it so they commit or roll back
   * together with the change they describe.
   */
  tx?: unknown;
}

const storage = new AsyncLocalStorage<RequestContext>();

/**
 * Prisma queries are lazy: `db.user.findMany()` only runs when something calls `.then()` on it.
 * If `fn` returns such a query and the caller awaits it *outside* `run()`, the query would
 * execute without the context. Resolving it here starts it while the context is still active.
 */
function startInsideContext<T>(value: T): T {
  if (value && typeof (value as { then?: unknown }).then === 'function') {
    return Promise.resolve(value) as T;
  }
  return value;
}

export const requestContext = {
  /** Run `fn` with a fresh context. Used per HTTP request, per job, and in tests. */
  run<T>(ctx: RequestContext, fn: () => T): T {
    return storage.run(ctx, () => startInsideContext(fn()));
  },

  /** Run `fn` with the current context plus overrides (inherits everything else). */
  with<T>(overrides: Partial<RequestContext>, fn: () => T): T {
    const current = storage.getStore() ?? { actorType: 'SYSTEM' as const };
    return storage.run({ ...current, ...overrides }, () => startInsideContext(fn()));
  },

  get(): RequestContext | undefined {
    return storage.getStore();
  },

  /** Mutates the current context in place (used by the auth guard after verifying the JWT). */
  set(values: Partial<RequestContext>): void {
    const store = storage.getStore();
    if (!store) throw new Error('requestContext.set() called outside a context');
    Object.assign(store, values);
  },

  organizationId(): string | undefined {
    return storage.getStore()?.organizationId;
  },
};

/**
 * The current organisation id, for `create` data (Prisma's types require it).
 * The tenant extension double-checks it, so passing it is safe and explicit.
 */
export function tenantId(): string {
  const id = requestContext.organizationId();
  if (!id) throw new Error('No tenant in the request context');
  return id;
}
