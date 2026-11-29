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
    // Several tests start the real service or the migrate command as a Node
    // process, sometimes twice in one test. On a busy CI machine one start
    // takes 1.5 to 2.7 seconds, which reached the default limit of 5 seconds.
    // The limit only guards against a test that hangs.
    testTimeout: 30_000,
    globalSetup: ['test/support/global-setup.ts'],
    // Gives each test file a Postgres schema of its own, so files can run at
    // the same moment against the one test database.
    setupFiles: ['test/support/isolated-schema.ts'],
  },
});
