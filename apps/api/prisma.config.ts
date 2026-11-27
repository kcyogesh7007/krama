import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma 7 no longer reads .env itself. Node can load it without a dotenv dependency.
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    // The seed uses the real services, so it runs from the compiled app (see src/seed.ts).
    seed: 'node dist/seed.js',
  },
  // Optional so `prisma generate` works in CI and Docker builds without a database.
  // Commands that need a database (migrate, studio) fail clearly if it is missing.
  ...(process.env.DATABASE_URL ? { datasource: { url: process.env.DATABASE_URL } } : {}),
});
