/**
 * Unit tests: *.spec.ts next to the code. Run with `pnpm test`.
 * Nest 12 packages are ESM-only, so Jest runs with --experimental-vm-modules on Node 24.9+
 * (see package.json), the same setup the official Nest 12 project template uses.
 * @type {import('jest').Config}
 */
module.exports = {
  rootDir: '.',
  testEnvironment: 'node',
  testRegex: 'src/.*\\.spec\\.ts$',
  moduleFileExtensions: ['js', 'json', 'ts'],
  // The generated Prisma client imports siblings as './x.js'; resolve those to the .ts source.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
  collectCoverageFrom: ['src/**/*.ts', '!src/generated/**', '!src/main.ts'],
  coverageDirectory: 'coverage',
};
