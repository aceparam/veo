// Shared lint rules for every workspace.
//
// `pnpm lint` runs ESLint once from the repository root, so a new app or
// package is linted without registering it anywhere. A workspace that needs
// extra rules adds its own `eslint.config.mjs` next to its `package.json`,
// spreads the default export of this file, and appends its additions. ESLint
// uses the configuration file nearest to each linted file.
//
// TypeScript rules use type information, so every `.ts` and `.tsx` file must
// be covered by the `include` of its workspace's `tsconfig.json`. That is also
// what makes `pnpm typecheck` check it.
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const typescriptFiles = ['**/*.{ts,tsx,mts,cts}'];
const javascriptFiles = ['**/*.{js,jsx,mjs,cjs}'];

export default defineConfig(
  // Paths are anchored to the repository root so that they still apply when a
  // workspace's own configuration spreads this one.
  {
    name: 'workspace/ignores',
    basePath: import.meta.dirname,
    ignores: [
      '**/node_modules/',
      '**/dist/',
      '**/build/',
      '**/out/',
      '**/coverage/',
      '**/.expo/',
      '**/.next/',
      '**/playwright-report/',
      '**/test-results/',
      '**/next-env.d.ts',
      '**/expo-env.d.ts',
      'apps/member/android/',
      'apps/member/ios/',
      'packages/contract/openapi/',
      'openspec/',
      '.claude/',
      '.agents/',
    ],
  },

  { linterOptions: { reportUnusedDisableDirectives: 'error' } },

  js.configs.recommended,

  // TypeScript: rules that use type information, so a forgotten `await` or a
  // promise passed where a plain callback is expected fails the lint.
  {
    files: typescriptFiles,
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },

  // JavaScript is used for tool configuration only, and runs in Node.
  {
    files: javascriptFiles,
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.cjs', '**/babel.config.js', '**/metro.config.js', '**/jest.config.js'],
    languageOptions: { sourceType: 'commonjs' },
  },

  // React: the two hook rules apply wherever hooks are written.
  {
    files: ['**/*.{ts,tsx,js,jsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },

  {
    rules: {
      eqeqeq: ['error', 'always'],
    },
  },

  // Keep last: turns off rules that would disagree with Prettier.
  prettier,
);
