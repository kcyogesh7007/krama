import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { E2E_DB_URL_FILE } from './paths';

/**
 * Starts a throwaway Postgres 16 in Docker and applies all migrations, once per e2e run.
 * The URL is handed to the tests through a file because globalSetup runs in a separate context.
 */
export default async function globalSetup() {
  const container = await new PostgreSqlContainer('postgres:16-alpine')
    .withDatabase('krama_test')
    .withUsername('krama')
    .withPassword('krama')
    .start();

  const url = container.getConnectionUri();
  execSync('npx prisma migrate deploy', {
    cwd: `${__dirname}/../..`,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });

  writeFileSync(E2E_DB_URL_FILE, url);
  (globalThis as { __PG__?: unknown }).__PG__ = container;
}
