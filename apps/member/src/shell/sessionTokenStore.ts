import * as SecureStore from 'expo-secure-store';

/**
 * Where the Android and iOS apps keep the session token: the device's
 * protected credential storage (the Android Keystore, the iOS Keychain),
 * through `expo-secure-store`. The token is never written anywhere else.
 *
 * The web build uses `sessionTokenStore.web.ts` instead, which stores
 * nothing: a browser carries the session in a cookie that page scripts
 * cannot read, and this module is not part of the web bundle.
 */
export interface SessionTokenStore {
  /** The stored token, or `null` when there is none or it cannot be read. Never throws. */
  read(): Promise<string | null>;
  /** Stores the token. Never throws: if the device refuses, the person stays signed in until the app closes. */
  write(token: string): Promise<void>;
  /** Removes the token. Never throws. */
  remove(): Promise<void>;
}

const KEY = 'session-token';

const options: SecureStore.SecureStoreOptions = {
  // iOS: readable only while the device is unlocked, and never copied to
  // another device through a backup. Android: expo-secure-store's backup
  // rules, which app.json asks for (`configureAndroidBackup`), leave its
  // store out of the cloud backup and of a transfer to a new device;
  // src/__tests__/android-backup.test.ts guards that.
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export const sessionTokenStore: SessionTokenStore = {
  async read() {
    try {
      return await SecureStore.getItemAsync(KEY, options);
    } catch {
      // A token that cannot be read is the same as no token: the person signs in again.
      return null;
    }
  },
  async write(token) {
    try {
      await SecureStore.setItemAsync(KEY, token, options);
    } catch {
      // Nothing better to do: the token is still held in memory for this run.
    }
  },
  async remove() {
    try {
      await SecureStore.deleteItemAsync(KEY, options);
    } catch {
      // The API has ended the session, or will refuse it: a leftover token is useless.
    }
  },
};
