import { existsSync, readdirSync } from 'node:fs';

import { inventory } from '@app/i18n/facts';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { Client } from 'pg';
import { beforeAll, describe, expect, it } from 'vitest';

import { migrateTestSchema, testDatabaseUrl, testSchemaName } from './support/database.ts';
import type { StoredColumn, StoredColumns } from './support/stored-data.ts';
import { storedColumns, storedDataProblems } from './support/stored-data.ts';

// Everything the database holds is described by the privacy notice's
// inventory, or is recorded as not personal data: task 2.3 of
// add-terms-and-privacy-notice, and the scenario "Everything stored is
// described" of the legal-documents spec.
//
// The columns are read from the database itself, after the repository's
// migrations have been applied to this file's schema the way the migrate
// command applies them. That is what a deployment's database holds, whoever
// wrote the migration and however: a column added by hand in a migration
// file is found, where a walk of the Drizzle table definitions would only
// find what somebody remembered to declare. The Drizzle definitions are then
// held to the same list, so a column declared in code and missing from the
// migrations is caught as well.

/** Every column of every table in a schema, as the database itself lists them. */
async function columnsOf(client: Client, schema: string): Promise<StoredColumn[]> {
  const result = await client.query<StoredColumn>(
    `select table_name as "table", column_name as "column"
       from information_schema.columns
      where table_schema = $1
      order by table_name, ordinal_position`,
    [schema],
  );
  return result.rows;
}

/** Runs `work` on one connection to this file's schema, in a transaction that is always undone. */
async function inScratchTransaction<Result>(work: (client: Client) => Promise<Result>) {
  const client = new Client({ connectionString: testDatabaseUrl() });
  await client.connect();
  try {
    await client.query('begin');
    return await work(client);
  } finally {
    await client.query('rollback').catch(() => undefined);
    await client.end();
  }
}

/** Every column the Drizzle definitions declare, from every module's `schema.ts`. */
async function declaredColumns(): Promise<string[]> {
  const modules = new URL('../src/modules/', import.meta.url);
  const declared: string[] = [];
  for (const entry of readdirSync(modules, { withFileTypes: true })) {
    const file = new URL(`${entry.name}/schema.ts`, modules);
    if (!entry.isDirectory() || !existsSync(file)) continue;
    const exported = (await import(/* @vite-ignore */ file.href)) as Record<string, unknown>;
    for (const value of Object.values(exported)) {
      if (!is(value, PgTable)) continue;
      const table = getTableConfig(value);
      for (const column of table.columns) declared.push(`${table.name}.${column.name}`);
    }
  }
  return declared.sort();
}

const MIGRATIONS_RECORD = '__drizzle_migrations';
let columns: StoredColumn[] = [];

beforeAll(async () => {
  await migrateTestSchema();
  columns = await inScratchTransaction((client) => columnsOf(client, testSchemaName()));
});

describe('every table and column of the database', () => {
  it('is mapped to an inventory item, or marked as not personal data with a reason', () => {
    // The tables of the data model and the migration tool's record.
    expect([...new Set(columns.map(({ table }) => table))]).toEqual([
      MIGRATIONS_RECORD,
      'account_event',
      'agreement',
      'closed_account',
      'code_failure',
      'former_member_notice',
      'invitation',
      'member',
      'member_notice',
      'profile',
      'profile_hold',
      'rate_limit',
      'removed_profile',
      'session',
      'sign_in_code',
    ]);
    expect(storedDataProblems(columns)).toEqual([]);
  });

  it('is the same list the Drizzle table definitions declare', async () => {
    const stored = columns
      .filter(({ table }) => table !== MIGRATIONS_RECORD)
      .map(({ table, column }) => `${table}.${column}`)
      .sort();
    expect(await declaredColumns()).toEqual(stored);
  });

  it('fails the check, by name, as soon as a migration adds a column', async () => {
    const withMore = await inScratchTransaction(async (client) => {
      await client.query('alter table member add column phone_number text');
      await client.query('alter table session add column device_name text');
      return columnsOf(client, testSchemaName());
    });
    expect(storedDataProblems(withMore)).toEqual([
      'member.phone_number is stored, and is neither mapped to an inventory item nor marked as not personal data (apps/api/test/support/stored-data.ts)',
      'session.device_name is stored, and is neither mapped to an inventory item nor marked as not personal data (apps/api/test/support/stored-data.ts)',
    ]);
    // Nothing of that is left behind.
    expect(await inScratchTransaction((client) => columnsOf(client, testSchemaName()))).toEqual(
      columns,
    );
  });

  it('fails the check, by name, as soon as a migration adds a table', async () => {
    const withMore = await inScratchTransaction(async (client) => {
      await client.query('create table contact (member_id uuid primary key, full_name text)');
      return columnsOf(client, testSchemaName());
    });
    expect(storedDataProblems(withMore)).toEqual([
      'contact.member_id is stored, and is neither mapped to an inventory item nor marked as not personal data (apps/api/test/support/stored-data.ts)',
      'contact.full_name is stored, and is neither mapped to an inventory item nor marked as not personal data (apps/api/test/support/stored-data.ts)',
    ]);
  });

  it('fails the check when a column loses its place in the map', () => {
    const { email: _email, ...member } = storedColumns.member;
    const without: StoredColumns = { ...storedColumns, member };
    expect(storedDataProblems(columns, without)).toEqual([
      'member.email is stored, and is neither mapped to an inventory item nor marked as not personal data (apps/api/test/support/stored-data.ts)',
      'the inventory says account holds "emailAddress", and no column of the database is mapped to it',
    ]);
  });

  it('fails the check when a column is waved through without a reason', () => {
    const waved: StoredColumns = {
      ...storedColumns,
      member: { ...storedColumns.member, created_at: { notPersonalData: 'A date.' } },
    };
    expect(storedDataProblems(columns, waved)).toEqual([
      'member.created_at is marked as not personal data without a reason',
      'the inventory says account holds "dateJoined", and no column of the database is mapped to it',
    ]);
  });

  it('fails the check when the map and the inventory no longer fit together', () => {
    const map = (use: StoredColumns[string][string]): StoredColumns => ({
      ...storedColumns,
      rate_limit: { ...storedColumns.rate_limit, count: use },
    });
    const problems = (use: object) =>
      storedDataProblems(columns, map(use as StoredColumns[string][string])).filter((problem) =>
        problem.startsWith('rate_limit.count'),
      );
    expect(problems({ item: 'visits', holds: 'count' })).toEqual([
      'rate_limit.count is mapped to visits, which is not an inventory item',
    ]);
    expect(problems({ item: 'limitCounts', holds: 'networkAddress' })).toEqual([
      'rate_limit.count is mapped to "networkAddress", which limitCounts does not hold',
    ]);
    expect(problems({ item: 'sentEmails', holds: 'emailAddress' })).toEqual([
      'rate_limit.count is mapped to sentEmails, which is not kept in the database',
    ]);
    // A column that was dropped, and is still in the map.
    expect(
      storedDataProblems(
        columns.filter(({ table, column }) => `${table}.${column}` !== 'invitation.label'),
      ),
    ).toEqual(['invitation.label is in the map, and the database has no such column']);
  });

  it('fails the check when the inventory says the database holds something that no column does', () => {
    const more = {
      ...inventory,
      account: { ...inventory.account, holds: [...inventory.account.holds, 'phoneNumber'] },
    } as unknown as Parameters<typeof storedDataProblems>[2];
    expect(storedDataProblems(columns, storedColumns, more)).toEqual([
      'the inventory says account holds "phoneNumber", and no column of the database is mapped to it',
    ]);
  });

  it('counts the optional label of an invitation and the keyed forms of an address as stored about people', () => {
    expect(storedColumns.invitation.label).toEqual({ item: 'invitations', holds: 'label' });
    expect(storedColumns.rate_limit.key).toEqual({
      item: 'limitCounts',
      holds: 'keyedHashOfEmailAddressOrNetworkAddress',
    });
    // The count of wrong codes (harden-sign-in, decisions 2 and 4).
    expect(storedColumns.code_failure).toEqual({
      key: { item: 'limitCounts', holds: 'keyedHashOfEmailAddressOrNetworkAddress' },
      started_at: { item: 'limitCounts', holds: 'timeTheCountBegan' },
      failures: { item: 'limitCounts', holds: 'count' },
      next_try_at: { item: 'limitCounts', holds: 'whenTheNextTryIsAllowed' },
    });
    const notPersonal = Object.entries(storedColumns).flatMap(([table, uses]) =>
      Object.entries(uses)
        .filter(([, use]) => 'notPersonalData' in use)
        .map(([column]) => `${table}.${column}`),
    );
    // Row identifiers (and the closed-account record's, where a breach
    // notice to a former member points to it), and the migration tool's
    // record. Nothing else.
    expect(notPersonal).toEqual([
      'agreement.id',
      'closed_account.id',
      'session.id',
      'sign_in_code.id',
      'invitation.id',
      'account_event.id',
      'former_member_notice.closed_account_id',
      'removed_profile.id',
      '__drizzle_migrations.id',
      '__drizzle_migrations.hash',
      '__drizzle_migrations.created_at',
    ]);
  });
});
