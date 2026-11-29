// Loaded into the real service by the test of what happens to a failure that
// nothing catches (`--import`), and by nothing else.
//
// When the file named by TEST_CRASH_TRIGGER appears, it fails the way a
// database statement fails, outside any request: an error whose message, and
// whose `detail` and `parameters`, repeat an email address. TEST_CRASH_KIND
// says whether it is thrown ("exception") or is the reason a promise that
// nobody waits for is rejected ("rejection").
import { existsSync } from 'node:fs';

const trigger = process.env.TEST_CRASH_TRIGGER ?? '';
const kind = process.env.TEST_CRASH_KIND ?? '';
const address = process.env.TEST_CRASH_ADDRESS ?? '';

function failure(): Error {
  return Object.assign(
    new Error(
      `duplicate key value violates unique constraint: Key (email)=(${address}) already exists.`,
    ),
    {
      code: '23505',
      detail: `Key (email)=(${address}) already exists.`,
      parameters: [address],
      query: 'insert into "member" ("email") values ($1)',
      params: [address],
    },
  );
}

if (trigger !== '') {
  const watching = setInterval(() => {
    if (!existsSync(trigger)) return;
    clearInterval(watching);
    if (kind === 'rejection') void Promise.reject(failure());
    else throw failure();
  }, 20);
}
