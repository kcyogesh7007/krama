/**
 * End-to-end tests against a real Postgres 16 started by Testcontainers (Docker must be running).
 * @type {import('jest').Config}
 */
module.exports = {
  rootDir: '..',
  testEnvironment: 'node',
  testRegex: 'test/.*\\.e2e-spec\\.ts$',
  moduleFileExtensions: ['js', 'json', 'ts'],
  // The generated Prisma client imports siblings as './x.js'; resolve those to the .ts source.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
  setupFiles: ['<rootDir>/test/helpers/env-setup.ts'],
  globalSetup: '<rootDir>/test/helpers/global-setup.ts',
  globalTeardown: '<rootDir>/test/helpers/global-teardown.ts',
  testTimeout: 60_000,
  // One file at a time (they share one database), each in a fresh worker process. Loading native
  // addons (argon2) again into a second test file's VM context crashed Node on Windows
  // (exit 0xC0000409) when everything ran in one process with --runInBand.
  maxWorkers: 1,
  workerIdleMemoryLimit: '1MB',
};
