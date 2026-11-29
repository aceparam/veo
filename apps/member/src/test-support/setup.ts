// Runs before every component test.
import { openUrlSpy } from './spies';

beforeEach(() => {
  // Forget what earlier tests announced or opened.
  jest.clearAllMocks();
  // The update button opens the store. Nothing can open an address in a
  // test, so the call is recorded instead.
  openUrlSpy().mockImplementation(() => Promise.resolve());
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});
