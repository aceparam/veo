// Component tests run once as the Android app and once as the iOS app, so
// behaviour that differs between the two (the store button, for example) is
// checked on each. The web build is checked in a real browser instead: see
// `e2e/` and `playwright.config.ts`.
const shared = {
  transformIgnorePatterns: [
    'node_modules/(?!(.pnpm|(jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg|standard-navigation))',
  ],
  setupFilesAfterEnv: ['<rootDir>/src/test-support/setup.ts'],
  // Browser tests belong to Playwright.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/e2e/', '<rootDir>/dist/'],
};

module.exports = {
  projects: [
    { preset: 'jest-expo/android', ...shared },
    { preset: 'jest-expo/ios', ...shared },
  ],
};
