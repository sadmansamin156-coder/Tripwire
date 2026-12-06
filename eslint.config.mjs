// @ts-check
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'extension/dist/**',
      'proxy/dist/**',
      'node_modules/**',
      'scripts/**/*.mjs',
      'fixtures/**',
      'playwright.config.ts',
      'vitest.config.ts',
    ],
  },
  {
    files: ['extension/src/**/*.ts', 'proxy/src/**/*.ts', 'tests/**/*.ts'],
    extends: [
      ...tseslint.configs.strictTypeChecked,
      ...tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-confusing-void-expression': 'off',
      '@typescript-eslint/no-non-null-assertion': 'warn',
    },
  },
);
