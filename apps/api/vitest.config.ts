import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

import { defineConfig } from 'vitest/config';

// The tests need one value from the environment: the database they run
// against. Outside CI it normally comes from `.env`; nothing else in that
// file is passed on, so no test can lean on a developer's local settings.
function testDatabaseUrlFromDotEnv(): string | undefined {
  try {
    return parseEnv(readFileSync(new URL('.env', import.meta.url), 'utf8')).TEST_DATABASE_URL;
  } catch {
    return undefined;
  }
}

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? testDatabaseUrlFromDotEnv();
if (testDatabaseUrl) process.env.TEST_DATABASE_URL = testDatabaseUrl;

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/support/global-setup.ts'],
  },
});
