import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['out/', 'dist/', 'release/', 'node_modules/'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': 'off',
    },
  },
  {
    files: ['src/main/**', 'src/preload/**', 'src/core/**', 'tests/**', '*.config.*'],
    languageOptions: { globals: globals.node },
  },
  {
    // Runs inside the QuickJS sandbox as a classic script (ES2020, no modules, no host globals).
    files: ['src/core/scripts/prelude.js'],
    languageOptions: { sourceType: 'script', globals: {} },
    rules: {
      '@typescript-eslint/no-dynamic-delete': 'off', // variable scopes are plain objects keyed by name
      'preserve-caught-error': 'off', // rethrown errors are messages for script authors
    },
  },
  {
    // Small CommonJS tools run with `electron` (e.g. scripts/render-icon.cjs).
    files: ['scripts/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['tests/**'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
  {
    // Renderer is a plain browser context: no Node or Electron APIs, only window.api.
    files: ['src/renderer/**'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*'], message: 'Renderer must not use Node APIs. Use window.api.' },
            { group: ['@core/http/*', '@core/scripts/*'], message: 'Main-process only module.' },
          ],
          paths: ['fs', 'path', 'electron', 'child_process', 'os', 'crypto'].map((name) => ({
            name,
            message: 'Renderer must not use Node/Electron APIs. Use window.api.',
          })),
        },
      ],
    },
  },
);
