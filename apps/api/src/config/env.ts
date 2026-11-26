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

    MAIL_DRIVER: z.enum(['console', 'resend', 'memory']).default('console'),
    MAIL_FROM: z.string().default('Krama <no-reply@krama.local>'),
    RESEND_API_KEY: z.string().optional(),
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
