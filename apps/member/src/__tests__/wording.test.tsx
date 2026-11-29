import { catalogues, createTranslator, en } from '@app/i18n';
import { screen } from '@testing-library/react-native';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { renderApp, testPlatform } from '../test-support/renderApp';
import type { StubApi } from '../test-support/stubApi';
import { stubApi } from '../test-support/stubApi';

const { t } = createTranslator('en');

const catalogueWording = new Set((Object.keys(en) as (keyof typeof en)[]).map((key) => t(key)));

const screens: [name: string, testID: string, arrange: (api: StubApi) => void][] = [
  ['home', 'home-screen', (api) => api.respondWithConfig()],
  ['loading', 'loading-screen', (api) => api.neverRespond()],
  ['cannot-connect', 'cannot-connect-screen', (api) => api.failWithNoNetwork()],
  [
    'update-required',
    'update-required-screen',
    (api) => api.respondWithError(426, 'update_required'),
  ],
];

describe(`wording on ${testPlatform}`, () => {
  // The loading state leaves a request open; its time limit must not outlive the test.
  beforeEach(() => jest.useFakeTimers());

  it.each(screens)(
    'everything the %s screen says comes from the message catalogue',
    async (_name, testID, arrange) => {
      const api = stubApi();
      arrange(api);
      await renderApp(api);
      const shown = await screen.findByTestId(testID);

      const said = shown
        .queryAll((element) => element.type === 'Text')
        .map((element) => element.children.filter((child) => typeof child === 'string').join(''));

      expect(said.length).toBeGreaterThan(0);
      for (const words of said) expect(catalogueWording).toContain(words);
    },
  );

  it('ships English as the only catalogue so far, which is also the fallback', () => {
    expect(Object.keys(catalogues)).toEqual(['en']);
  });
});

describe('the product name', () => {
  const appDirectory = path.resolve(__dirname, '../..');
  // Generated output and local configuration: none of it is the app's source.
  const skipped = new Set([
    'node_modules',
    'dist',
    // The export built for the integration test and the weight measurement.
    'build',
    '.expo',
    'test-results',
    'playwright-report',
    // Lighthouse reports written by `pnpm measure:web`.
    '.lighthouseci',
    '.env',
  ]);

  function filesUnder(directory: string): string[] {
    return readdirSync(directory)
      .filter((name) => !skipped.has(name))
      .flatMap((name) => {
        const file = path.join(directory, name);
        return statSync(file).isDirectory() ? filesUnder(file) : [file];
      });
  }

  it('is written nowhere in the member app: it comes from the catalogue alone', () => {
    const name = new RegExp(`\\b${en['product.name']}\\b`);
    const offenders = filesUnder(appDirectory)
      .filter((file) => name.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(appDirectory, file));

    expect(offenders).toEqual([]);
  });
});
