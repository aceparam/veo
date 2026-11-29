import { Client } from 'pg';

import { dropAbandonedTestSchemas } from './database.ts';

// Runs once before any test. The tests use a real Postgres (design decision
// 6), so a missing or unreachable test database stops the run here with one
// clear message instead of failing test by test.
export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Copy apps/api/.env.example to apps/api/.env, or set the variable, and see apps/api/README.md for creating the local database.',
    );
  }

  const client = new Client({ connectionString: url, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    await client.query('select 1');
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    const reason = typeof code === 'string' ? code : 'no connection';
    throw new Error(
      `The test database in TEST_DATABASE_URL cannot be reached (${reason}). Start Postgres and see apps/api/README.md for creating the local database.`,
      { cause: error },
    );
  } finally {
    await client.end().catch(() => undefined);
  }

  // Each test file works in a schema of its own and drops it when it ends. A
  // run that was stopped half-way leaves its schemas behind; clear those.
  await dropAbandonedTestSchemas(url);
}
