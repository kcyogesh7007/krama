import { z } from 'zod';

const csv = z.string().transform((s) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean),
);

/**
 * Every environment variable the API reads. The app refuses to boot if this fails,
 * so a missing secret is caught at deploy time instead of at the first request.
 * Keep `.env.example` in sync with this file.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    /** Set to 1 behind Railway/Render/Fly so req.ip is the client, not the proxy. */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),

    DATABASE_URL: z.url(),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    /** Secure cookies need HTTPS. Defaults to true in production. */
    COOKIE_SECURE: z.stringbool().optional(),

    /** Browser origins allowed to call the API, comma-separated. */
    CORS_ORIGINS: csv.default(['http://localhost:5180']),
    /** Base URL of the web app, used in email links. */
    WEB_APP_URL: z.url().default('http://localhost:5180'),

    /** console (dev), resend (production), memory (API tests), file (browser tests read MAIL_DIR). */
    MAIL_DRIVER: z.enum(['console', 'resend', 'memory', 'file']).default('console'),
    MAIL_DIR: z.string().optional(),
    MAIL_FROM: z.string().default('Krama <no-reply@krama.local>'),
    RESEND_API_KEY: z.string().optional(),

    /** `s3` for SeaweedFS locally and Cloudflare R2/S3 in production; `memory` in tests. */
    STORAGE_DRIVER: z.enum(['s3', 'memory']).default('s3'),
    /** Leave empty for AWS. Local: http://localhost:9000. R2: https://<account>.r2.cloudflarestorage.com */
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().default('us-east-1'),
    S3_BUCKET: z.string().min(3).default('krama'),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    /** SeaweedFS and MinIO need path-style URLs (http://host/bucket/key). R2 accepts both. */
    S3_FORCE_PATH_STYLE: z.stringbool().default(true),
    /** Create the bucket on startup if missing. Development convenience only. */
    S3_CREATE_BUCKET: z.stringbool().default(false),

    /** Redis for BullMQ (reminders, daily digest). */
    REDIS_URL: z.url().default('redis://localhost:6379'),
    /** Run the scheduled jobs in this process. Off in tests; on in exactly one place in production. */
    JOBS_ENABLED: z.stringbool().default(true),
    /** Per-IP rate limits (auth, public forms, portal sign-in). Only ever off in tests. */
    RATE_LIMIT_ENABLED: z.stringbool().default(true),
    /** How long a student stays signed in to the portal. */
    PORTAL_SESSION_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  })
  .superRefine((env, ctx) => {
    if (env.MAIL_DRIVER === 'resend' && !env.RESEND_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['RESEND_API_KEY'],
        message: 'Required when MAIL_DRIVER=resend',
      });
    }
    if (env.NODE_ENV === 'production' && env.MAIL_DRIVER !== 'resend') {
      ctx.addIssue({ code: 'custom', path: ['MAIL_DRIVER'], message: 'Use resend in production' });
    }
    if (env.MAIL_DRIVER === 'file' && !env.MAIL_DIR) {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_DIR'],
        message: 'Required when MAIL_DRIVER=file',
      });
    }
    if (env.STORAGE_DRIVER === 's3') {
      for (const key of ['S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const) {
        if (!env[key]) {
          ctx.addIssue({ code: 'custom', path: [key], message: 'Required when STORAGE_DRIVER=s3' });
        }
      }
    }
    if (env.NODE_ENV === 'production' && !env.RATE_LIMIT_ENABLED) {
      ctx.addIssue({
        code: 'custom',
        path: ['RATE_LIMIT_ENABLED'],
        message: 'Must be on in production',
      });
    }
    if (env.NODE_ENV === 'production' && env.STORAGE_DRIVER !== 's3') {
      ctx.addIssue({ code: 'custom', path: ['STORAGE_DRIVER'], message: 'Use s3 in production' });
    }
  })
  .transform((env) => ({
    ...env,
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
  }));

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    // Print variable names only, never values (they may be secrets).
    const problems = result.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}
