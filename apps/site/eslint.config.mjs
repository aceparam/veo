// Lint rules for the public site: the shared workspace rules plus the rules
// Next.js publishes for its own conventions.
import next from '@next/eslint-plugin-next';
import { defineConfig } from 'eslint/config';

import workspace from '../../eslint.config.mjs';

export default defineConfig(
  ...workspace,

  {
    name: 'site/next',
    files: ['src/**/*.{ts,tsx}'],
    plugins: { '@next/next': next },
    settings: { next: { rootDir: import.meta.dirname } },
    rules: {
      ...next.configs.recommended.rules,
      ...next.configs['core-web-vitals'].rules,
    },
  },

  // A page opens itself to search engines only through `publicContent`
  // (src/indexing.ts). Writing `robots` by hand in a page would sidestep that.
  {
    name: 'site/indexing',
    files: ['src/app/**/*.{ts,tsx}'],
    ignores: ['src/app/layout.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Property[key.name="robots"], Property[key.value="robots"]',
          message:
            'Do not set robots in a page. Routes are not indexable by default; mark public content with publicContent() from src/indexing.ts.',
        },
      ],
    },
  },
);
