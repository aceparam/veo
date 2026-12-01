// Lint rules for the public site: the shared workspace rules plus the rules
// Next.js publishes for its own conventions.
import next from '@next/eslint-plugin-next';
import { defineConfig } from 'eslint/config';

import workspace from '../../eslint.config.mjs';

/**
 * Nothing in the site is HTML given to React as such. Listed apart because a
 * later block that sets `no-restricted-syntax` replaces the rule's whole
 * list, so each block that sets it repeats these.
 */
const textOnly = [
  {
    selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
    message:
      'Pages show text only. Give React a string; never HTML through dangerouslySetInnerHTML.',
  },
  {
    selector: 'Property[key.name="dangerouslySetInnerHTML"]',
    message:
      'Pages show text only. Give React a string; never HTML through dangerouslySetInnerHTML.',
  },
];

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

  // Every word on a page is text. The terms and the privacy notice carry the
  // name and city of the person responsible, which come from settings of the
  // build; they must never be read as markup (the security review of the
  // name and city settings, 2026-11-30).
  {
    name: 'site/text-only',
    files: ['src/**/*.{ts,tsx}'],
    rules: { 'no-restricted-syntax': ['error', ...textOnly] },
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
        ...textOnly,
        {
          selector: 'Property[key.name="robots"], Property[key.value="robots"]',
          message:
            'Do not set robots in a page. Routes are not indexable by default; mark public content with publicContent() from src/indexing.ts.',
        },
      ],
    },
  },
);
