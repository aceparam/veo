import { userEvent } from '@testing-library/react-native';

/**
 * A person using the app in a test: pressing and typing as they would.
 *
 * `renderApp` leaves Jest on fake timers, so the pauses a real press or key
 * stroke takes are moved along here instead of being waited for.
 */
export function user() {
  return userEvent.setup({ advanceTimers: jest.advanceTimersByTimeAsync });
}
