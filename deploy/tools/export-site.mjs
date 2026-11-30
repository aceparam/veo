// Builds the public site's static export for the deployment, while the web
// image is built.
//
//   node deploy/tools/export-site.mjs <output directory>
//
// The site is built as plain files, served from the root of its own domain,
// and as a preview in the sense of apps/site/README.md (SITE_PREVIEW=1): while
// the product runs under a holding name, no page of it may be indexed. That
// name is the setting PRODUCT_NAME, read from the environment and checked by
// settings.mjs with the rest; apps/site/src/wording.ts reads it while the
// pages are rendered. The export is then checked: every page closed to
// search engines, the configured name shown and not the message catalogue's
// own, no robots.txt, and no address of a development machine.
import { spawnSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import path from 'node:path';

import { en } from '../../packages/i18n/src/en.ts';
import {
  ExportError,
  requireEveryPageNotIndexable,
  requireNoDevelopmentAddress,
  requireNoRobotsFile,
  requireProductName,
} from './check-export.mjs';
import { readSettings, SettingsError, wordingBuildVariables } from './settings.mjs';

const SITE_DIRECTORY = path.join(import.meta.dirname, '..', '..', 'apps', 'site');

function main() {
  const output = process.argv[2];
  if (output === undefined) {
    console.error('Usage: node deploy/tools/export-site.mjs <output directory>');
    return 2;
  }
  const directory = path.resolve(output);
  const settings = readSettings(process.env);

  const next = path.join(SITE_DIRECTORY, 'node_modules', 'next', 'dist', 'bin', 'next');
  const built = spawnSync(process.execPath, [next, 'build'], {
    cwd: SITE_DIRECTORY,
    env: {
      ...process.env,
      ...wordingBuildVariables(settings),
      SITE_STATIC_EXPORT: '1',
      SITE_PREVIEW: '1',
      // The root of the host, whatever the environment says.
      SITE_BASE_PATH: '',
      NEXT_TELEMETRY_DISABLED: '1',
    },
    stdio: 'inherit',
  });
  if (built.error) throw built.error;
  if (built.status !== 0) {
    throw new ExportError(`The site export failed with exit status ${String(built.status)}.`);
  }

  // Next.js always writes a static export to `out` in the site's directory.
  rmSync(directory, { recursive: true, force: true });
  cpSync(path.join(SITE_DIRECTORY, 'out'), directory, { recursive: true });

  requireEveryPageNotIndexable(directory);
  requireProductName(directory, settings.productName, en['product.name']);
  requireNoRobotsFile(directory);
  requireNoDevelopmentAddress(directory);
  console.log(
    `The site export is in ${directory}: a preview, with no page indexable, under the configured name.`,
  );
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  if (!(error instanceof SettingsError) && !(error instanceof ExportError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
