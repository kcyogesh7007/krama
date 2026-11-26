import { HttpStatus, Injectable } from '@nestjs/common';
import { idempotencyKeySchema } from '@krama/shared';
import { sha256 } from '../../common/crypto';
import { AppException } from '../../common/errors';
import { Prisma } from '../../generated/prisma/client';
import { tenantId } from '../context/request-context';
import { PrismaService } from '../prisma/prisma.service';
import type { ScopedTx } from '../prisma/tenant.extension';

/** Stored responses are kept this long; after that the key can be reused. */
const TTL_MS = 24 * 60 * 60 * 1000;

export interface IdempotentResult<T> {
  status: number;
  body: T;
  /** True when this is a stored response to an earlier identical request. */
  replayed: boolean;
}

/** JSON with sorted keys, so {a,b} and {b,a} hash the same. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

const toJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * Makes "record a payment" safe to retry. The client sends an `Idempotency-Key` header (a fresh
 * UUID per form submission). The first request runs; every repeat with the same key and the same
 * body gets the stored response back, even if the two requests arrive at the same time.
 *
 * How: the key row is inserted first, in the same transaction as the payment. A concurrent
 * duplicate blocks on the unique index until the first commits, then fails and replays.
 * If the work fails, the transaction rolls back the key too, so the client can retry.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async run<T>(
    opts: { key: string | undefined; scope: string; userId: string; payload: unknown },
    work: (tx: ScopedTx) => Promise<T>,
    status = HttpStatus.CREATED,
  ): Promise<IdempotentResult<T>> {
    const key = this.parseKey(opts.key);
    const requestHash = sha256(`${opts.scope}\n${canonical(opts.payload)}`);

    const earlier = await this.replay<T>(key, requestHash);
    if (earlier) return earlier;

    try {
      const body = await this.prisma.transaction(async (tx) => {
        const row = await tx.idempotencyKey.create({
          data: {
            organizationId: tenantId(),
            userId: opts.userId,
            key,
            scope: opts.scope,
            requestHash,
            responseStatus: 0, // in progress; filled in below, in the same transaction
            responseBody: {},
            expiresAt: new Date(Date.now() + TTL_MS),
          },
          select: { id: true },
        });
        const result = toJson(await work(tx));
        await tx.idempotencyKey.update({
          where: { id: row.id },
          data: { responseStatus: status, responseBody: result as Prisma.InputJsonValue },
        });
        return result;
      });
      return { status, body, replayed: false };
    } catch (err) {
      // Lost the race to an identical request: return its response.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const winner = await this.replay<T>(key, requestHash);
        if (winner) return winner;
      }
      throw err;
    }
  }

  private parseKey(raw: string | undefined): string {
    if (!raw) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'IDEMPOTENCY_KEY_REQUIRED',
        'Send an Idempotency-Key header (a new UUID for each submission)',
      );
    }
    const parsed = idempotencyKeySchema.safeParse(raw);
    if (!parsed.success) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'IDEMPOTENCY_KEY_INVALID',
        parsed.error.issues[0]?.message ?? 'Invalid Idempotency-Key',
      );
    }
    return parsed.data;
  }

  private async replay<T>(key: string, requestHash: string): Promise<IdempotentResult<T> | null> {
    const row = await this.prisma.db.idempotencyKey.findFirst({ where: { key } });
    if (!row) return null;
    if (row.expiresAt < new Date()) {
      await this.prisma.db.idempotencyKey.deleteMany({ where: { id: row.id } });
      return null;
    }
    if (row.requestHash !== requestHash) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used for a different request',
      );
    }
    return { status: row.responseStatus, body: row.responseBody as T, replayed: true };
  }
}
