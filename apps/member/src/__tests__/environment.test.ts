import { readFileSync } from 'node:fs';
import path from 'node:path';

import appConfig from '../../app.json';
import { defaultStoreUrls, readEnvironment } from '../shell/environment';
import { testPlatform } from '../test-support/renderApp';

const installed = { platform: testPlatform, version: '1.4.0' };

/** The variables every build must set. */
const required = {
  EXPO_PUBLIC_API_BASE_URL: 'https://api.example.test',
  EXPO_PUBLIC_CONTACT_EMAIL: 'help@example.com',
  EXPO_PUBLIC_CONTACT_REPLY_DAYS: '2',
};

describe(`app configuration on ${testPlatform}`, () => {
  it('reads the API address from the public build-time variable', () => {
    const environment = readEnvironment(required, installed);

    expect(environment).toEqual({
      apiBaseUrl: 'https://api.example.test',
      platform: testPlatform,
      version: '1.4.0',
      storeUrls: defaultStoreUrls,
      contact: { email: 'help@example.com', replyDays: 2 },
    });
  });

  it('identifies itself by the platform it runs on and the version in app.json', () => {
    const environment = readEnvironment({
      ...required,
      EXPO_PUBLIC_API_BASE_URL: 'http://localhost:3001',
    });

    expect(environment.platform).toBe(testPlatform);
    expect(environment.version).toBe(appConfig.expo.version);
  });

  it.each([
    ['is not set', { EXPO_PUBLIC_API_BASE_URL: undefined }],
    ['is empty', { EXPO_PUBLIC_API_BASE_URL: '' }],
  ])('stops with a message naming the variable when the API address %s', (_name, variables) => {
    expect(() => readEnvironment({ ...required, ...variables }, installed)).toThrow(
      /EXPO_PUBLIC_API_BASE_URL is not set.*\.env\.example/,
    );
  });

  it.each(['not a url', 'ftp://api.example.test', 'javascript:alert(1)'])(
    'stops with a message naming the variable when the API address is %s',
    (value) => {
      expect(() =>
        readEnvironment({ ...required, EXPO_PUBLIC_API_BASE_URL: value }, installed),
      ).toThrow(/EXPO_PUBLIC_API_BASE_URL must be an http or https URL/);
    },
  );

  it('uses the store addresses when they are set, and the store front pages when they are empty', () => {
    const base = required;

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
        { ...required, EXPO_PUBLIC_IOS_STORE_URL: 'http://apps.example.test' },
        installed,
      ),
    ).toThrow(/EXPO_PUBLIC_IOS_STORE_URL must be an https URL/);
  });

  it('refuses an installed version that is not a semantic version', () => {
    expect(() => readEnvironment(required, { platform: testPlatform, version: '1.4' })).toThrow(
      /semantic version/,
    );
  });

  describe('the contact address and reply time', () => {
    it('reads both from the public build-time variables', () => {
      const environment = readEnvironment(
        {
          ...required,
          EXPO_PUBLIC_CONTACT_EMAIL: 'support@example.com',
          EXPO_PUBLIC_CONTACT_REPLY_DAYS: '1',
        },
        installed,
      );

      expect(environment.contact).toEqual({ email: 'support@example.com', replyDays: 1 });
    });

    it.each([
      ['EXPO_PUBLIC_CONTACT_EMAIL', undefined],
      ['EXPO_PUBLIC_CONTACT_EMAIL', ''],
      ['EXPO_PUBLIC_CONTACT_REPLY_DAYS', undefined],
      ['EXPO_PUBLIC_CONTACT_REPLY_DAYS', ''],
    ])('stops with a message naming %s when it is %p', (name, value) => {
      expect(() => readEnvironment({ ...required, [name]: value }, installed)).toThrow(
        new RegExp(`${name} is not set.*\\.env\\.example`),
      );
    });

    it.each(['not an address', 'help@', 'https://example.com/contact'])(
      'refuses a contact address that is not an email address: %s',
      (value) => {
        expect(() =>
          readEnvironment({ ...required, EXPO_PUBLIC_CONTACT_EMAIL: value }, installed),
        ).toThrow(/EXPO_PUBLIC_CONTACT_EMAIL must be an email address/);
      },
    );

    it.each(['0', '-1', '1.5', 'two', '100', ' 2'])(
      'refuses a reply time that is not a whole number of days from 1 to 99: %p',
      (value) => {
        expect(() =>
          readEnvironment({ ...required, EXPO_PUBLIC_CONTACT_REPLY_DAYS: value }, installed),
        ).toThrow(/EXPO_PUBLIC_CONTACT_REPLY_DAYS must be a whole number of days from 1 to 99/);
      },
    );

    it('names every variable that is missing, in one message', () => {
      expect(() => readEnvironment({}, installed)).toThrow(
        /EXPO_PUBLIC_API_BASE_URL is not set; EXPO_PUBLIC_CONTACT_EMAIL is not set; EXPO_PUBLIC_CONTACT_REPLY_DAYS is not set/,
      );
    });

    it('is given a placeholder under example.com in .env.example, with both variables set', () => {
      const example = readFileSync(path.resolve(__dirname, '../../.env.example'), 'utf8');

      expect(example).toMatch(/^EXPO_PUBLIC_CONTACT_EMAIL=[a-z]+@example\.com$/m);
      expect(example).toMatch(/^EXPO_PUBLIC_CONTACT_REPLY_DAYS=[1-9][0-9]?$/m);
    });
  });
});
