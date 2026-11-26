/** @type {import('jest').Config} */
export default {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  extensionsToTreatAsEsm: ['.ts'],
  transform: {
    '^.+\.ts$': ['ts-jest', { useESM: true, tsconfig: 'tsconfig.json' }],
  },
  // Sources import siblings as './x.js' (required by NodeNext); point Jest at the .ts file.
  moduleNameMapper: { '^(\.{1,2}/.*)\.js$': '$1' },
};
