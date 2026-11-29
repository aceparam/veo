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

  describe(`the API address in the ${testPlatform} app`, () => {
    const withAddress = (address: string, platform: typeof testPlatform | 'web' = testPlatform) =>
      readEnvironment(
        { ...required, EXPO_PUBLIC_API_BASE_URL: address },
        { platform, version: '1.4.0' },
      );

    it.each([
      'https://api.example.test',
      'https://api.example.test:8443/',
      'HTTPS://api.example.test',
      'https://192.168.1.20',
    ])('may be any https address: %s', (address) => {
      expect(withAddress(address).apiBaseUrl).toBe(address);
    });

    it.each([
      'http://localhost:3001',
      'http://localhost',
      'http://localhost/',
      'http://LOCALHOST:3001',
      'http://127.0.0.1:3001',
      'http://127.8.9.10',
      'http://[::1]:3001',
      // What the Android emulator calls the development machine.
      'http://10.0.2.2:3001',
    ])('may be http when it is this machine: %s', (address) => {
      expect(withAddress(address).apiBaseUrl).toBe(address);
    });

    it.each([
      ['a server on the internet', 'http://api.example.test'],
      ['a machine on the local network', 'http://192.168.1.20:3001'],
      ['a neighbour of the emulator address', 'http://10.0.2.3:3001'],
      ['an address that only starts like the emulator address', 'http://10.0.2.20:3001'],
      ['a name that only starts with localhost', 'http://localhost.example.test'],
      ['a name that only ends with localhost', 'http://notlocalhost:3001'],
      ['localhost in the path, not the host', 'http://example.test/localhost'],
      ['localhost as a user name', 'http://localhost@example.test'],
      ['localhost and a port as a user name and password', 'http://localhost:3001@example.test'],
      ['a name that only starts with 127', 'http://127.0.0.1.example.test'],
      ['another IPv6 address', 'http://[::2]:3001'],
      ['every address of this machine, which is not one host', 'http://0.0.0.0:3001'],
    ])('must be https otherwise: %s is refused, naming the variable', (_name, address) => {
      expect(() => withAddress(address)).toThrow(
        /^App configuration is not valid: EXPO_PUBLIC_API_BASE_URL must be an https URL in the Android and iOS apps, unless it is this machine .*\.env\.example/,
      );
    });

    it('is named together with whatever else is wrong, in one message', () => {
      expect(() =>
        readEnvironment(
          { ...required, EXPO_PUBLIC_API_BASE_URL: 'http://api.example.test' },
          { platform: testPlatform, version: 'not-a-version' },
        ),
      ).toThrow(/EXPO_PUBLIC_API_BASE_URL must be an https URL/);
      expect(() =>
        readEnvironment(
          {
            ...required,
            EXPO_PUBLIC_API_BASE_URL: 'http://api.example.test',
            EXPO_PUBLIC_CONTACT_EMAIL: '',
          },
          installed,
        ),
      ).toThrow(/EXPO_PUBLIC_CONTACT_EMAIL is not set/);
    });

    it('keeps the web rule on web: http or https, wherever it is', () => {
      for (const address of [
        'http://api.example.test',
        'http://192.168.1.20:3001',
        'http://localhost:3001',
        'https://api.example.test',
      ]) {
        expect(withAddress(address, 'web').apiBaseUrl).toBe(address);
      }
      expect(() => withAddress('ftp://api.example.test', 'web')).toThrow(
        /EXPO_PUBLIC_API_BASE_URL must be an http or https URL/,
      );
    });

    it('passes with the address in .env.example, which the CI build of the Android app is given', () => {
      const example = readFileSync(path.resolve(__dirname, '../../.env.example'), 'utf8');
      const address = /^EXPO_PUBLIC_API_BASE_URL=(.*)$/m.exec(example)?.[1] ?? '';
      expect(address).toBe('http://localhost:3001');
      expect(withAddress(address).apiBaseUrl).toBe(address);
    });
  });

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
