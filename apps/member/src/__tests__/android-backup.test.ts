import { readFileSync } from 'node:fs';
import path from 'node:path';

import appConfig from '../../app.json';
import { testPlatform } from '../test-support/renderApp';

// Android's backup must not carry the stored session to another device
// (owed before any store release). The session token is kept by
// expo-secure-store (src/shell/sessionTokenStore.ts): its value, encrypted
// with a key in the Android Keystore, sits in the app's shared preferences
// file "SecureStore". expo-secure-store's config plugin points the app's
// manifest at backup rules that leave that file out of the cloud backup
// (Android 11 and lower: fullBackupContent; 12 and higher: the
// cloud-backup part of dataExtractionRules) and out of a transfer from
// device to device (the device-transfer part, which `allowBackup="false"`
// alone does not stop on Android 12 and higher). app.json asks for those
// rules by name, and these tests fail if that is undone or if the rules stop
// leaving the file out. Nothing here has run on a device.

type PluginEntry = string | [string, Record<string, unknown>?];
type ManifestAttributes = Record<string, string>;
type ManifestMod = (config: {
  name: string;
  slug: string;
  modResults: { manifest: { $: object; application: { $: ManifestAttributes }[] } };
  modRequest: Record<string, unknown>;
}) => Promise<{ modResults: { manifest: { application: { $: ManifestAttributes }[] } } }>;

type SecureStorePlugin = (
  config: object,
  options?: object,
) => { mods: { android: { manifest: ManifestMod } } };

const plugins = appConfig.expo.plugins as PluginEntry[];
const secureStoreEntry = plugins.find(
  (entry): entry is [string, Record<string, unknown>] =>
    Array.isArray(entry) && entry[0] === 'expo-secure-store',
);

/** The application element of a manifest after expo-secure-store's plugin has run on it, as prebuild runs it. */
async function manifestAfterPlugin(): Promise<ManifestAttributes> {
  // The plugin is CommonJS, and loaded the way Expo loads it.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const loaded: unknown = require('expo-secure-store/app.plugin.js');
  const plugin = (loaded as { default: SecureStorePlugin }).default;
  const config = plugin({ name: 'member', slug: 'member' }, secureStoreEntry?.[1]);
  const result = await config.mods.android.manifest({
    name: 'member',
    slug: 'member',
    modResults: {
      manifest: {
        $: {},
        application: [{ $: { 'android:name': '.MainApplication', 'android:allowBackup': 'true' } }],
      },
    },
    modRequest: { platform: 'android', modName: 'manifest', introspect: true },
  });
  const application = result.modResults.manifest.application[0];
  if (!application) throw new Error('the manifest has no application element');
  return application.$;
}

/** One of expo-secure-store's backup rule files. */
function rules(name: string): string {
  const packageRoot = path.dirname(require.resolve('expo-secure-store/package.json'));
  return readFileSync(path.join(packageRoot, 'android/src/main/res/xml', `${name}.xml`), 'utf8');
}

describe(`Android backup of the stored session (checked on ${testPlatform})`, () => {
  it('asks expo-secure-store, by name, for its backup rules', () => {
    expect(secureStoreEntry).toBeDefined();
    expect(secureStoreEntry?.[1]).toMatchObject({ configureAndroidBackup: true });
  });

  it('points the manifest at the rules that leave the session out, for every Android version', async () => {
    const application = await manifestAfterPlugin();
    expect(application['android:fullBackupContent']).toBe('@xml/secure_store_backup_rules');
    expect(application['android:dataExtractionRules']).toBe(
      '@xml/secure_store_data_extraction_rules',
    );
  });

  it('has rules that leave the session store out of the cloud backup and out of a transfer to a new device', () => {
    const exclusion = '<exclude domain="sharedpref" path="SecureStore"/>';
    expect(rules('secure_store_backup_rules')).toContain(exclusion);
    const extraction = rules('secure_store_data_extraction_rules');
    for (const part of ['cloud-backup', 'device-transfer']) {
      const section = new RegExp(`<${part}>([\\s\\S]*?)</${part}>`).exec(extraction)?.[1] ?? '';
      expect(section).toContain(exclusion);
    }
  });

  it('sets no backup rules of its own that would stop the plugin from applying them', () => {
    // The plugin leaves the manifest alone, with a warning, when other rules are already there.
    const { plugins: _plugins, ...rest } = appConfig.expo;
    const others = plugins.filter(
      (entry) => (Array.isArray(entry) ? entry[0] : entry) !== 'expo-secure-store',
    );
    expect(JSON.stringify([rest, others])).not.toMatch(/backup|dataExtraction/i);
  });
});
