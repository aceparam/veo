import { afterAll } from 'vitest';

import { createTestSchema, dropTestSchema } from './database.ts';

// Listed under `setupFiles` in vitest.config.ts, so it runs before every test
// file: the file gets an empty Postgres schema of its own, and loses it when
// its last test has finished. See `database.ts` for how a test reaches it.
const schema = await createTestSchema();

afterAll(() => dropTestSchema(schema));
