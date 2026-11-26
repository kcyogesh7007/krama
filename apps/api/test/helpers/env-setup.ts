import { readFileSync } from 'node:fs';
import { E2E_DB_URL_FILE } from './paths';

/**
 * Runs before each e2e test file is imported (Jest `setupFiles`).
 * It has to: ConfigModule validates the environment as soon as AppModule is imported,
 * and process.env wins over apps/api/.env.
 */
Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: readFileSync(E2E_DB_URL_FILE, 'utf8'),
  JWT_ACCESS_SECRET: 'e2e-secret-that-is-long-enough-for-validation-0123456789',
  MAIL_DRIVER: 'memory',
  STORAGE_DRIVER: 'memory',
  CORS_ORIGINS: 'http://localhost:5180',
  WEB_APP_URL: 'http://localhost:5180',
});
