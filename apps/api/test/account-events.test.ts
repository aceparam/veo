import { randomUUID } from 'node:crypto';

import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { accountEventKinds, recordAccountEvent } from '../src/modules/account-events/index.ts';
import { TEST_START_TIME } from './support/app.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';

const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() => db.execute(sql`truncate table account_event`));

async function stored() {
  const result = await db.execute<Record<string, unknown>>(sql`select * from account_event`);
  return result.rows;
}

describe('the record of an account event', () => {
  it('has room for the account identifier, the kind and the time, and for nothing else', async () => {
    const columns = await db.execute<{ name: string }>(
      sql`select column_name as name from information_schema.columns
           where table_schema = current_schema() and table_name = 'account_event' order by 1`,
    );
    // `id` only tells one record from another.
    expect(columns.rows.map((row) => row.name)).toEqual(['at', 'id', 'kind', 'member_id']);
  });

  it.each(accountEventKinds)('stores exactly those three for %s', async (kind) => {
    const memberId = randomUUID();
    await recordAccountEvent(db, { memberId, kind, at: TEST_START_TIME });

    const rows = await stored();
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(['at', 'id', 'kind', 'member_id']);
    expect(rows[0]).toMatchObject({ member_id: memberId, kind });
    expect(new Date(String(rows[0]?.at))).toEqual(TEST_START_TIME);
  });

  it('covers an account being created, signed in to, suspended, restored and deleted, and its sessions ended by the operator', () => {
    expect([...accountEventKinds].sort()).toEqual(
      [
        'account_created',
        'account_deleted',
        'sessions_ended',
        'signed_in',
        'restored',
        'suspended',
      ].sort(),
    );
  });

  it('refuses a kind it does not know', async () => {
    await expect(
      db.execute(
        sql`insert into account_event (member_id, kind, at) values (${randomUUID()}, 'viewed_profile', now())`,
      ),
    ).rejects.toThrow();
  });

  it('ignores anything else it is handed: there is nowhere to put it', async () => {
    const memberId = randomUUID();
    const withMore = {
      memberId,
      kind: 'signed_in',
      at: TEST_START_TIME,
      networkAddress: '203.0.113.7',
      email: 'asha@example.com',
      userAgent: 'TestPhone/1.0',
    } as const;
    await recordAccountEvent(db, withMore);

    const text = JSON.stringify(await stored());
    expect(text).not.toContain('203.0.113.7');
    expect(text).not.toContain('asha');
    expect(text).not.toContain('TestPhone');
  });

  it('outlives the account it is about: it is not tied to the member record', async () => {
    const keys = await db.execute<{ count: string }>(
      sql`select count(*) as count from pg_constraint
           where contype = 'f' and conrelid = 'account_event'::regclass`,
    );
    expect(Number(keys.rows[0]?.count)).toBe(0);
  });
});
