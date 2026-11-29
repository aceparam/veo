// Runs before every component test.
import type * as SecureStoreDouble from './secureStore';
import { secureItems, secureStoreFailure } from './secureStore';
import { openUrlSpy } from './spies';

// The device's protected storage, held in memory. See `secureStore.ts`.
jest.mock('expo-secure-store', () => {
  const { secureStoreDouble } = jest.requireActual<typeof SecureStoreDouble>('./secureStore');
  return secureStoreDouble;
});

beforeEach(() => {
  // Forget what earlier tests announced, opened or stored.
  jest.clearAllMocks();
  secureItems.clear();
  secureStoreFailure.current = null;
  // The update button and the document links open an address outside the
  // app. Nothing can open one in a test, so the call is recorded instead.
  openUrlSpy().mockImplementation(() => Promise.resolve());
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});
