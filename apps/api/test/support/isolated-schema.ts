import { afterAll } from 'vitest';

import { closeFileTestDatabase, createTestSchema, dropTestSchema } from './database.ts';

// Listed under `setupFiles` in vitest.config.ts, so it runs before every test
// file: the file gets an empty Postgres schema of its own, and loses it when
// its last test has finished. See `database.ts` for how a test reaches it.
const schema = await createTestSchema();

afterAll(async () => {
  await closeFileTestDatabase();
  await dropTestSchema(schema);
});
