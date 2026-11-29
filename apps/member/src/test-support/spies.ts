import { AccessibilityInfo, Linking } from 'react-native';

/** Everything announced to the screen reader in this test so far, oldest first. */
export function announcements(): string[] {
  return jest
    .spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mock.calls.map(([message]) => message);
}

/**
 * The recorder that stands in for opening an address outside the app. Its
 * calls are the addresses the app tried to open; a test can also make it fail.
 */
export function openUrlSpy() {
  return jest.spyOn(Linking, 'openURL');
}
