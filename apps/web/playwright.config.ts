import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests for the critical flows. They start their own API (port 3100, database
 * `krama_e2e`) and web server (port 5190), so they never touch your dev data. Needs
 * `docker compose up -d` for Postgres and S3. Run with `pnpm test:ui` from the repo root.
 */
const API_PORT = 3100;
const WEB_PORT = 5190;
export const MAIL_DIR = join(import.meta.dirname, 'e2e', '.mail');
const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgresql://krama:krama@localhost:5433/krama_e2e?schema=public';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /portal-mobile/ },
    // Students mostly use phones.
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /portal-mobile/ },
  ],
  webServer: [
    {
      // The built API (run `pnpm --dir ../api build` first; `pnpm test:ui` does).
      command: 'pnpm --dir ../api exec prisma migrate deploy && node ../api/dist/main.js',
      url: `http://localhost:${API_PORT}/api/v1/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      stdout: 'ignore',
      env: {
        NODE_ENV: 'development',
        PORT: String(API_PORT),
        LOG_LEVEL: 'warn',
        DATABASE_URL,
        JWT_ACCESS_SECRET: 'playwright-secret-that-is-long-enough-0123456789',
        COOKIE_SECURE: 'false',
        CORS_ORIGINS: `http://localhost:${WEB_PORT}`,
        WEB_APP_URL: `http://localhost:${WEB_PORT}`,
        MAIL_DRIVER: 'file',
        MAIL_DIR,
        STORAGE_DRIVER: 's3',
        S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
        S3_REGION: 'us-east-1',
        S3_BUCKET: 'krama-e2e',
        S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? 'krama',
        S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? 'krama-dev-secret',
        S3_FORCE_PATH_STYLE: 'true',
        S3_CREATE_BUCKET: 'true',
        JOBS_ENABLED: 'false',
        RATE_LIMIT_ENABLED: 'true',
      },
    },
    {
      command: `pnpm exec vite --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}`, WEB_PORT: String(WEB_PORT) },
    },
  ],
});
