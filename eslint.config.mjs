import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import prettierConfig from 'eslint-config-prettier';

export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', '.agents/**', 'vitest.config.ts'],
  },
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      ...prettierConfig.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    files: ['src/modules/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^@/modules/[^/]+/(?!index\\.js$).+',
              message:
                'Cross-module internal imports are forbidden by ARCHITECTURE.md. Import only from the module root/index.ts.',
            },
            {
              regex: '^\\.\\./\\.\\./.+',
              message:
                'Relative parent traversal out of a module is forbidden by ARCHITECTURE.md. Import other modules via @/modules/<name>/index.js.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/modules/*/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^@/modules/[^/]+/(?!index\\.js$).+',
              message:
                'Cross-module internal imports are forbidden by ARCHITECTURE.md. Import only from the module root/index.ts.',
            },
            {
              regex: '^\\.\\./.+',
              message:
                'Relative parent imports out of a module are forbidden by ARCHITECTURE.md. Import other modules via @/modules/<name>/index.js.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'src/routes/**/*.ts',
      'src/jobs/**/*.ts',
      'src/platform/**/*.ts',
      'src/db/**/*.ts',
      'scripts/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^@/modules/[^/]+/(?!index\\.js$).+',
              message:
                'Deep imports into module internals are forbidden by ARCHITECTURE.md. Import only from @/modules/<name>/index.js.',
            },
            {
              regex: '^(\\.\\./)+modules/[^/]+/(?!index\\.js$).+',
              message:
                'Deep relative imports into module internals are forbidden by ARCHITECTURE.md. Import only from @/modules/<name>/index.js.',
            },
          ],
        },
      ],
    },
  },
];
