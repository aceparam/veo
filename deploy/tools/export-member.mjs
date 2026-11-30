// Builds the member web app's static export for the deployment, while the web
// image is built.
//
//   node deploy/tools/export-member.mjs <output directory>
//
// The settings (DOMAIN, CONTACT_EMAIL, CONTACT_REPLY_DAYS) are read from the
// environment and checked by settings.mjs. From them come the variables the
// app is built with, the same ones a developer sets in apps/member/.env. The
// export is then checked: it must hold the configured API address, and no
// address of a development machine.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { ExportError, filesContaining, requireNoDevelopmentAddress } from './check-export.mjs';
import { memberBuildVariables, readSettings, SettingsError } from './settings.mjs';

const MEMBER_DIRECTORY = path.join(import.meta.dirname, '..', '..', 'apps', 'member');

function main() {
  const output = process.argv[2];
  if (output === undefined) {
    console.error('Usage: node deploy/tools/export-member.mjs <output directory>');
    return 2;
  }
  const directory = path.resolve(output);
  const settings = readSettings(process.env);

  const expo = path.join(MEMBER_DIRECTORY, 'node_modules', 'expo', 'bin', 'cli');
  const built = spawnSync(
    process.execPath,
    [expo, 'export', '--platform', 'web', '--output-dir', directory],
    {
      cwd: MEMBER_DIRECTORY,
      // Given in the environment, these win over an apps/member/.env, so the
      // export is the same whatever file a machine happens to have.
      env: { ...process.env, ...memberBuildVariables(settings), EXPO_NO_TELEMETRY: '1', CI: '1' },
      stdio: 'inherit',
    },
  );
  if (built.error) throw built.error;
  if (built.status !== 0) {
    throw new ExportError(`The member export failed with exit status ${String(built.status)}.`);
  }

  if (filesContaining(directory, settings.memberOrigin).length === 0) {
    throw new ExportError(
      'The member export does not hold the configured API address (https://app.DOMAIN). It would call somewhere else, or nowhere.',
    );
  }
  requireNoDevelopmentAddress(directory);
  console.log(`The member export is in ${directory}, built for the configured domain.`);
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  if (!(error instanceof SettingsError) && !(error instanceof ExportError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
