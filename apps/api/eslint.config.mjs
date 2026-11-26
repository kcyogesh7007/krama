import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'src/generated/**', '*.cjs'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.jest } },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // Raw SQL bypasses the tenant extension. Only reports/exports (and the health check) may use it,
      // and they must filter by organizationId themselves. See CLAUDE.md "Tenant isolation".
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'MemberExpression[property.name=/^\\$(queryRaw|executeRaw|queryRawUnsafe|executeRawUnsafe)$/]',
          message:
            'Raw SQL bypasses tenant isolation. Use it only in reports/exports with an explicit organizationId filter.',
        },
      ],
    },
  },
  {
    files: ['src/modules/reports/**', 'src/modules/exports/**', 'src/modules/health/**'],
    rules: { 'no-restricted-syntax': 'off' },
  },
);
