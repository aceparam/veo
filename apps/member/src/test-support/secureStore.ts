// Stands in for the device's protected storage in component tests. The real
// module needs the Android Keystore or the iOS Keychain, which Jest does not
// have. `setup.ts` installs this in place of `expo-secure-store` and empties
// it before every test.

/** What is in the device's protected storage, by key. */
export const secureItems = new Map<string, string>();

/** A reason for the next reads, writes or removals to fail, as a locked or broken store would. */
export const secureStoreFailure: { current: Error | null } = { current: null };

const fail = () => (secureStoreFailure.current ? Promise.reject(secureStoreFailure.current) : null);

export const secureStoreDouble = {
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'when-unlocked-this-device-only',
  getItemAsync: jest.fn((key: string) => fail() ?? Promise.resolve(secureItems.get(key) ?? null)),
  setItemAsync: jest.fn((key: string, value: string) => {
    const failure = fail();
    if (failure) return failure;
    secureItems.set(key, value);
    return Promise.resolve();
  }),
  deleteItemAsync: jest.fn((key: string) => {
    const failure = fail();
    if (failure) return failure;
    secureItems.delete(key);
    return Promise.resolve();
  }),
};

/** The key the app keeps the session token under. */
export const SESSION_TOKEN_KEY = 'session-token';
