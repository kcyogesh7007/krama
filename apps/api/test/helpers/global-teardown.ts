import { rmSync } from 'node:fs';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { E2E_DB_URL_FILE } from './paths';

export default async function globalTeardown() {
  await (globalThis as { __PG__?: StartedPostgreSqlContainer }).__PG__?.stop();
  rmSync(E2E_DB_URL_FILE, { force: true });
}
