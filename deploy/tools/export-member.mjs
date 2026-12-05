// Builds the member web app's static export for the deployment, while the web
// image is built.
//
//   node deploy/tools/export-member.mjs <output directory>
//
// The settings (DOMAIN, PRODUCT_NAME, RESPONSIBLE_PERSON_NAME,
// RESPONSIBLE_PERSON_CITY, CONTACT_EMAIL, CONTACT_REPLY_DAYS) are read from
// the environment and checked by settings.mjs. From them come the variables
// the app is built with, the same ones a developer sets in apps/member/.env,
// and the product's name and the name of the person who runs the service,
// which apps/member/app.config.ts reads. The export is then checked: it must
// hold the configured API address, show the configured name and not the
// message catalogue's own, hold the name of the person responsible, which
// its sign-up screen says, hold no sentence of the terms or the privacy
// notice, and hold no address of a development machine.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { documentsEn } from '../../packages/i18n/src/documents/en.ts';
import { en } from '../../packages/i18n/src/en.ts';
import { RESPONSIBLE_PERSON_NAME_SETTING } from '../../packages/i18n/src/responsible-person.ts';
import {
  ExportError,
  filesContaining,
  requireNoDevelopmentAddress,
  requireNoDocumentWording,
  requireProductName,
  requireSettingReached,
} from './check-export.mjs';
import {
  memberBuildVariables,
  readSettings,
  SettingsError,
  wordingBuildVariables,
} from './settings.mjs';

const MEMBER_DIRECTORY = path.join(import.meta.dirname, '..', '..', 'apps', 'member');

function main() {
  const output = process.argv[2];
  if (output === undefined) {
    console.error('Usage: node deploy/tools/export-member.mjs <output directory>');
    return 2;
  }
  const directory = path.resolve(output);
  // The clickable demo is built only by apps/member/scripts/build-demo.mjs.
  // Its settings would make this export the demo, so they are refused here.
  for (const setting of ['MEMBER_DEMO', 'MEMBER_DEMO_SITE_BASE_PATH']) {
    if (process.env[setting] !== undefined) {
      throw new ExportError(
        `${setting} is set. It builds the demo for the Pages preview, never the deployed app. Unset it and run this again.`,
      );
    }
  }
  const settings = readSettings(process.env);

  // The bundler keeps what it has compiled, and what it keeps does not know
  // which name it was compiled with: a store filled by another build would
  // hand this one that build's name, and this build would leave its own
  // behind for the next. So this export has a store to itself, which is
  // empty before and removed afterwards.
  const store = mkdtempSync(path.join(tmpdir(), 'member-export-'));
  const expo = path.join(MEMBER_DIRECTORY, 'node_modules', 'expo', 'bin', 'cli');
  let built;
  try {
    built = spawnSync(
      process.execPath,
      [expo, 'export', '--platform', 'web', '--output-dir', directory],
      {
        cwd: MEMBER_DIRECTORY,
        // Given in the environment, these win over an apps/member/.env, so the
        // export is the same whatever file a machine happens to have.
        env: {
          ...process.env,
          ...memberBuildVariables(settings),
          ...wordingBuildVariables(settings),
          EXPO_METRO_CACHE_OUTPUT_DIR: store,
          EXPO_NO_TELEMETRY: '1',
          CI: '1',
        },
        stdio: 'inherit',
      },
    );
  } finally {
    rmSync(store, { recursive: true, force: true });
  }
  if (built.error) throw built.error;
  if (built.status !== 0) {
    throw new ExportError(`The member export failed with exit status ${String(built.status)}.`);
  }

  if (filesContaining(directory, settings.memberOrigin).length === 0) {
    throw new ExportError(
      'The member export does not hold the configured API address (https://app.DOMAIN). It would call somewhere else, or nowhere.',
    );
  }
  requireProductName(directory, settings.productName, en['product.name']);
  // As the value of `responsibleName` in the configuration compiled into
  // the app, and not merely somewhere: a short name is found inside any word.
  requireSettingReached(
    directory,
    RESPONSIBLE_PERSON_NAME_SETTING,
    settings.responsibleName,
    'Its sign-up screen would show a placeholder where it says who runs the service.',
    'responsibleName',
  );
  requireNoDocumentWording(directory, documentsEn, en);
  requireNoDevelopmentAddress(directory);
  console.log(
    `The member export is in ${directory}, built for the configured domain, under the configured name and with the name of the person who runs the service.`,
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
