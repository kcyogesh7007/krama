/**
 * Imported first by seed.ts: ConfigModule validates the environment as soon as AppModule loads,
 * so these overrides must run before that import.
 */
process.env.MAIL_DRIVER = 'memory';
process.env.JOBS_ENABLED = 'false';
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'warn';
