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

/**
 * Software that reaches production without passing through the check above.
 *
 * `pnpm check:licences` reads the npm dependencies and nothing else. The two
 * container images of deploy/ are built on base images that bring an
 * operating system and a web server with them, and those are distributed to
 * the server inside our images. Nothing here is checked by a program: this is
 * the record of what is in them, for a lawyer to confirm (design.md of
 * deploy-invite-only-pilot, Open Questions: "Licences of the system software
 * inside the base images"). Keep it in step with the `FROM` lines of
 * deploy/api.Dockerfile and deploy/web.Dockerfile when a base image changes.
 */
export const baseImages = [
  {
    image: 'node (Docker Official Image), the "trixie-slim" variant',
    usedBy: 'deploy/api.Dockerfile: the API image is built on it and runs on it.',
    contains:
      'Node.js (MIT, with bundled components under their own permissive licences: V8 is BSD-3-Clause, OpenSSL is Apache-2.0, ICU has its own Unicode licence) on Debian 13: glibc (LGPL-2.1-or-later), GNU coreutils, bash and others under GPL-2.0 or GPL-3.0, apt and dpkg (GPL-2.0-or-later). The image definition removes npm (Artistic-2.0), Corepack and Yarn from the files a container sees, but their bytes remain in the base layers that are pulled with the image.',
    question:
      'The GPL and LGPL programs are separate, unmodified programs that the API runs beside and does not link into its own code, which is the usual reading of "mere aggregation". The image is pulled from a private registry to our own server and is given to nobody else. Confirm that this is not distribution that carries source obligations for us, and what would change if an image were ever handed to someone outside.',
    confirmation: PENDING,
  },
  {
    image: 'caddy (Docker Official Image), the "alpine" variant',
    usedBy: 'deploy/web.Dockerfile: the web image is built on it and runs on it.',
    contains:
      'Caddy (Apache-2.0), a Go program with its dependencies compiled in under their own licences (mostly Apache-2.0, MIT and BSD), on Alpine Linux: musl libc (MIT), BusyBox (GPL-2.0-only), apk-tools (GPL-2.0-only), and the Mozilla certificate list (MPL-2.0).',
    question:
      'The same question as for the Node image, for BusyBox and apk-tools. Also confirm that serving the member app and the public site with an unmodified Caddy carries no notice obligation beyond keeping the licence files that are in the image.',
    confirmation: PENDING,
  },
  {
    image: 'node (the same image), as the build stage of both image definitions',
    usedBy:
      'deploy/api.Dockerfile and deploy/web.Dockerfile: installs dependencies and builds the two static exports. Nothing of the stage itself is in a final image; what is copied out of it is the installed production dependencies of the API, which `pnpm check:licences` already covers, and the built exports.',
    contains: 'As above, plus pnpm (MIT) fetched by Corepack.',
    question: 'None beyond the above: build tools that are not distributed.',
    confirmation: PENDING,
  },
];

// Kept out of the install instead of excepted: sharp, an optional dependency
// of Next.js whose prebuilt libvips binaries (@img/sharp-libvips-*) are
// LGPL-3.0-or-later. See `ignoredOptionalDependencies` in pnpm-workspace.yaml.
