// The dependency licence policy, checked by `pnpm check:licences`
// (scripts/licence-check.mjs).
//
// Legal counsel's advice (design.md, decision 9): permissive licences are
// allowed; GPL and AGPL fail. Anything that is neither is refused until
// someone decides about it here, by name, with a reason.
//
// This file records engineering decisions for a lawyer to confirm. It is not
// legal advice.

/** The licences legal counsel named. SPDX identifiers. */
export const allowedLicences = ['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0'];

/**
 * Licences treated as equivalent to the ones above: permissive, with no
 * obligation to share source. Counsel's advice says "and similar"; this list
 * is how that was read, and each entry is PENDING CONFIRMATION BY A QUALIFIED
 * LAWYER.
 */
export const equivalentLicences = {
  '0BSD': 'BSD without even the attribution condition.',
  'MIT-0': 'MIT without the attribution condition.',
  'BlueOak-1.0.0': 'Blue Oak Model License: permissive, with a patent grant. OSI-approved.',
  Unlicense: 'A public-domain dedication with a permissive fallback licence. OSI-approved.',
  'CC0-1.0': 'A public-domain dedication. Only reached today as one side of "MIT OR CC0-1.0".',
  'Python-2.0': 'The Python licence: permissive. OSI-approved. Used by argparse 2.',
  'PSF-2.0': 'The Python Software Foundation licence: permissive. Used by argparse 3.',
};

/**
 * Licence families that always fail. No exception below can allow them: a
 * package under one of these has to be removed or replaced.
 */
export const deniedLicences = /^A?GPL(-|$)/i;

const PENDING = 'Pending confirmation by a qualified lawyer.';

/**
 * Packages allowed although their licence is not on the lists above. Each one
 * is a decision about that package only:
 *
 * - `package`: the exact name, or a prefix ending in `*` for a family of
 *   per-platform binaries.
 * - `licence`: the licence the decision was made for. If the package changes
 *   licence, the exception stops applying and the check fails.
 * - `scope`: `development` means the package may only be reached through
 *   `devDependencies`; if it ever appears among the dependencies that
 *   applications are built from, the check fails. `any` allows it there too.
 * - `reason`: why it is acceptable.
 */
export const exceptions = [
  {
    package: 'axe-core',
    licence: 'MPL-2.0',
    scope: 'development',
    reason:
      'The accessibility rule engine the browser tests run. It is used unmodified, only in tests, and is in no build that reaches users. MPL-2.0 obligations attach to distributing or modifying its files, and neither happens.',
    confirmation: PENDING,
  },
  {
    package: '@axe-core/playwright',
    licence: 'MPL-2.0',
    scope: 'development',
    reason:
      'The connector between axe-core and Playwright. Same use as axe-core: unmodified, tests only, never shipped.',
    confirmation: PENDING,
  },
  {
    package: 'lightningcss',
    licence: 'MPL-2.0',
    scope: 'any',
    reason:
      'A CSS compiler that Expo\'s bundler and Vite run while building. It is a dependency of the "expo" package, so it is installed with the member app, but it runs on the build machine only: none of its code is in the web export or the mobile app. Used unmodified.',
    confirmation: PENDING,
  },
  {
    package: 'lightningcss-*',
    licence: 'MPL-2.0',
    scope: 'any',
    reason: 'The prebuilt binary of lightningcss for the build machine. Same use as lightningcss.',
    confirmation: PENDING,
  },
  {
    package: 'caniuse-lite',
    licence: 'CC-BY-4.0',
    scope: 'any',
    reason:
      'Browser support data, not code. Build tools (browserslist, in Next.js and Expo) read it to decide what to compile; the data itself is not copied into anything that ships. CC-BY-4.0 asks for attribution when the data is redistributed, which does not happen.',
    confirmation: PENDING,
  },
  {
    package: 'sentry',
    licence: 'FSL-1.1-Apache-2.0',
    scope: 'development',
    reason:
      "The Sentry command-line tool, installed only because Lighthouse (the performance budget check) depends on Sentry's error-reporting library. It is never run: error reporting is switched off in both lighthouserc.cjs files. The Functional Source License is not an open-source licence; it permits any use except offering a competing product, and each release becomes Apache-2.0 two years after it is published. It is in no build that reaches users. Counsel has not seen this one: it was found when the check was first run.",
    confirmation: PENDING,
  },
];

// Kept out of the install instead of excepted: sharp, an optional dependency
// of Next.js whose prebuilt libvips binaries (@img/sharp-libvips-*) are
// LGPL-3.0-or-later. See `ignoredOptionalDependencies` in pnpm-workspace.yaml.
