import appConfig from '../../app.json';
import { defaultStoreUrls, readEnvironment } from '../shell/environment';
import { testPlatform } from '../test-support/renderApp';

const installed = { platform: testPlatform, version: '1.4.0' };

describe(`app configuration on ${testPlatform}`, () => {
  it('reads the API address from the public build-time variable', () => {
    const environment = readEnvironment(
      { EXPO_PUBLIC_API_BASE_URL: 'https://api.example.test' },
      installed,
    );

    expect(environment).toEqual({
      apiBaseUrl: 'https://api.example.test',
      platform: testPlatform,
      version: '1.4.0',
      storeUrls: defaultStoreUrls,
    });
  });

  it('identifies itself by the platform it runs on and the version in app.json', () => {
    const environment = readEnvironment({ EXPO_PUBLIC_API_BASE_URL: 'http://localhost:3001' });

    expect(environment.platform).toBe(testPlatform);
    expect(environment.version).toBe(appConfig.expo.version);
  });

  it.each([
    ['is not set', {}],
    ['is empty', { EXPO_PUBLIC_API_BASE_URL: '' }],
  ])('stops with a message naming the variable when the API address %s', (_name, variables) => {
    expect(() => readEnvironment(variables, installed)).toThrow(
      /EXPO_PUBLIC_API_BASE_URL is not set.*\.env\.example/,
    );
  });

  it.each(['not a url', 'ftp://api.example.test', 'javascript:alert(1)'])(
    'stops with a message naming the variable when the API address is %s',
    (value) => {
      expect(() => readEnvironment({ EXPO_PUBLIC_API_BASE_URL: value }, installed)).toThrow(
        /EXPO_PUBLIC_API_BASE_URL must be an http or https URL/,
      );
    },
  );

  it('uses the store addresses when they are set, and the store front pages when they are empty', () => {
    const base = { EXPO_PUBLIC_API_BASE_URL: 'https://api.example.test' };

    expect(
      readEnvironment(
        {
          ...base,
          EXPO_PUBLIC_ANDROID_STORE_URL: 'https://play.google.com/store/apps/details?id=example',
          EXPO_PUBLIC_IOS_STORE_URL: '',
        },
        installed,
      ).storeUrls,
    ).toEqual({
      android: 'https://play.google.com/store/apps/details?id=example',
      ios: defaultStoreUrls.ios,
    });
  });

  it('refuses a store address that is not https', () => {
    expect(() =>
      readEnvironment(
        {
          EXPO_PUBLIC_API_BASE_URL: 'https://api.example.test',
          EXPO_PUBLIC_IOS_STORE_URL: 'http://apps.example.test',
        },
        installed,
      ),
    ).toThrow(/EXPO_PUBLIC_IOS_STORE_URL must be an https URL/);
  });

  it('refuses an installed version that is not a semantic version', () => {
    expect(() =>
      readEnvironment(
        { EXPO_PUBLIC_API_BASE_URL: 'https://api.example.test' },
        { platform: testPlatform, version: '1.4' },
      ),
    ).toThrow(/semantic version/);
  });
});
