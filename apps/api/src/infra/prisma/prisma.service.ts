import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client';
import type { Env } from '../../config/env';
import { requestContext } from '../context/request-context';
import { createScopedClient, type ScopedClient, type ScopedTx } from './tenant.extension';

/**
 * Two clients, on purpose:
 *  - `db`       tenant-scoped + audited. Use this for all domain code.
 *  - `unscoped` raw client. Only for auth (login happens before we know the org),
 *               global token tables, health checks and explicit cross-org admin tasks.
 *               Every use should be easy to justify in review; grep for `.unscoped`.
 */
@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  readonly unscoped: PrismaClient;
  readonly db: ScopedClient;

  constructor(config: ConfigService<Env, true>) {
    const adapter = new PrismaPg({ connectionString: config.get('DATABASE_URL', { infer: true }) });
    this.unscoped = new PrismaClient({ adapter });
    this.db = createScopedClient(this.unscoped);
  }

  async onModuleInit() {
    await this.unscoped.$connect();
  }

  async onModuleDestroy() {
    await this.unscoped.$disconnect();
  }

  /**
   * Interactive transaction on the scoped client. Audit rows written inside it
   * share the transaction, so a rollback removes them too.
   */
  transaction<T>(fn: (tx: ScopedTx) => Promise<T>): Promise<T> {
    return this.db.$transaction((tx) => requestContext.with({ tx }, () => fn(tx as ScopedTx)));
  }
}
