import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase, MIGRATIONS_FOLDER, runMigrations } from '../src/modules/database/index.ts';
import { UNREACHABLE_DATABASE_URL } from './support/app.ts';
import { sharedTestDatabaseUrl } from './support/database.ts';
import { runNode } from './support/process.ts';

// These tests are about the database as a whole: the repository's migrations
// applied the way the migrate command applies them, with its own record of
// what has been applied. So they use the test database as it is configured
// and not this file's schema. Nothing here reads or writes rows outside
// schemas it creates and drops itself.
const url = sharedTestDatabaseUrl();

async function query<Row extends Record<string, unknown>>(text: string): Promise<Row[]> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<Row>(text)).rows;
  } finally {
    await client.end();
  }
}

/** The tables of design decision 3. */
const DATA_MODEL_TABLES = [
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
];

async function tablesIn(schema: string): Promise<string[]> {
  const rows = await query<{ name: string }>(
    `select table_name as name from information_schema.tables where table_schema = '${schema}' order by table_name`,
  );
  return rows.map((row) => row.name);
}

async function columnsIn(schema: string): Promise<string[]> {
  const rows = await query<{ name: string }>(
    `select table_name || '.' || column_name || ' ' || data_type as name
       from information_schema.columns where table_schema = '${schema}' order by 1`,
  );
  return rows.map((row) => row.name);
}

async function appliedMigrations(schema = 'drizzle'): Promise<number> {
  const rows = await query<{ count: string }>(
    `select count(*) as count from "${schema}"."__drizzle_migrations"`,
  );
  return Number(rows[0]?.count);
}

describe('database connection', () => {
  it('runs a query through Drizzle against Postgres 16', async () => {
    const database = createDatabase({ url });
    try {
      const result = await database.db.execute<{ major: number }>(
        sql`select current_setting('server_version_num')::int / 10000 as major`,
      );
      expect(result.rows).toEqual([{ major: 16 }]);
      expect(await database.isReachable()).toBe(true);
    } finally {
      await database.close();
    }
  });

  it('reports an unreachable database as not reachable, without throwing', async () => {
    const database = createDatabase({ url: UNREACHABLE_DATABASE_URL });
    try {
      expect(await database.isReachable()).toBe(false);
    } finally {
      await database.close();
    }
  });
});

describe('migrations in the repository', () => {
  it('has a journal written by drizzle-kit, with a file for every entry', () => {
    const journal = JSON.parse(
      readFileSync(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'),
    ) as { dialect: string; entries: Array<{ tag: string }> };
    expect(journal.dialect).toBe('postgresql');
    for (const entry of journal.entries) {
      expect(existsSync(join(MIGRATIONS_FOLDER, `${entry.tag}.sql`))).toBe(true);
    }
  });

  it('has five migrations, which create the tables of the data model and nothing else', () => {
    const journal = JSON.parse(
      readFileSync(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'),
    ) as { entries: Array<{ tag: string }> };
    expect(journal.entries.map((entry) => entry.tag)).toEqual([
      '0000_sign_in_and_accounts',
      // The record of which notices were emailed to each member (task 5.1 of
      // add-terms-and-privacy-notice).
      '0001_member_notices',
      // The record of which breach notices were emailed to each former
      // member (the founder's decision of 2026-12-01, in the second review
      // of task 3.6).
      '0002_former_member_notices',
      // Profiles, the copy of a removed one, and the profile agreement
      // (add-member-profiles, task 1.5).
      '0003_profiles',
      // The count of wrong codes behind the growing waits (harden-sign-in,
      // task 1.3).
      '0004_code_failure',
    ]);

    const created: string[] = [];
    for (const name of [
      '0000_sign_in_and_accounts.sql',
      '0001_member_notices.sql',
      '0002_former_member_notices.sql',
      '0003_profiles.sql',
      '0004_code_failure.sql',
    ]) {
      const migration = readFileSync(join(MIGRATIONS_FOLDER, name), 'utf8');
      created.push(
        ...[...migration.matchAll(/CREATE TABLE "([a-z_]+)"/g)].map((match) => match[1] ?? ''),
      );
      // The one exception: 0003 replaces the check on the kinds of
      // agreement with a wider one, and says it cannot be undone.
      const widened = 'ALTER TABLE "agreement" DROP CONSTRAINT "agreement_kind_known";';
      if (name === '0003_profiles.sql') {
        expect(migration).toContain(widened);
        expect(migration).toMatch(/^-- cannot-be-undone: /);
      }
      expect(migration.replace(widened, '')).not.toMatch(
        /\bDROP\b|\bINSERT INTO\b|^UPDATE\b|\bDELETE FROM\b|\bTRUNCATE\b/m,
      );
    }
    expect(created.sort()).toEqual(DATA_MODEL_TABLES);
  });

  it('applies, as committed, to a database that does not have the tables, and creates them', async () => {
    await runMigrations(url);
    expect(await tablesIn('public')).toEqual(DATA_MODEL_TABLES);
    expect(await appliedMigrations()).toBe(5);
  });

  it('is safe to run twice: the second run changes nothing and keeps what is stored', async () => {
    await runMigrations(url);
    const marker = `migration-marker-${randomBytes(8).toString('hex')}`;
    await query(
      `insert into "public"."rate_limit" (key, window_start, count) values ('${marker}', now(), 1)`,
    );
    try {
      const before = await columnsIn('public');
      await runMigrations(url);
      await runMigrations(url);

      expect(await appliedMigrations()).toBe(5);
      expect(await columnsIn('public')).toEqual(before);
      expect(
        await query(`select count from "public"."rate_limit" where key = '${marker}'`),
      ).toEqual([{ count: 1 }]);
    } finally {
      await query(`delete from "public"."rate_limit" where key = '${marker}'`);
    }
  });

  it('can be started by several instances at once', async () => {
    await expect(
      Promise.all(Array.from({ length: 4 }, () => runMigrations(url))),
    ).resolves.toBeDefined();
  });
});

describe('the migrate command', () => {
  it('succeeds against the local Postgres, and succeeds again when run twice', async () => {
    for (const _run of ['first', 'second']) {
      const finished = await runNode('src/migrate.ts', { DATABASE_URL: url });
      expect(finished.stderr).toBe('');
      expect(finished.exitCode).toBe(0);
      expect(finished.stdout).toContain('Migrations are up to date.');
    }
  });

  it('fails with a message naming DATABASE_URL when it is not set', async () => {
    const finished = await runNode('src/migrate.ts', {});
    expect(finished.exitCode).toBe(1);
    expect(finished.stderr).toContain('DATABASE_URL is required but is not set');
  });

  it('fails clearly when the database is unreachable, without printing the password', async () => {
    const finished = await runNode('src/migrate.ts', {
      DATABASE_URL: 'postgres://app:not-a-real-password@127.0.0.1:1/unreachable',
    });
    expect(finished.exitCode).toBe(1);
    expect(finished.stderr).toContain('Migrations failed');
    expect(finished.stderr).toContain('ECONNREFUSED');
    expect(finished.stderr + finished.stdout).not.toContain('not-a-real-password');
  });
});

// How a migration is recorded and followed by the next one, shown with two
// small migrations from a temporary folder. Everything it creates
// lives in two throwaway schemas, so the record of real migrations in the
// test database is never touched.
describe('a migration', () => {
  const suffix = randomBytes(4).toString('hex');
  const dataSchema = `migration_test_${suffix}`;
  const recordSchema = `migration_record_${suffix}`;
  const folder = mkdtempSync(join(tmpdir(), 'api-migrations-'));
  const options = { migrationsFolder: folder, migrationsSchema: recordSchema };

  function writeJournal(tags: readonly string[]) {
    const entries = tags.map((tag, index) => ({
      idx: index,
      version: '7',
      when: 1_700_000_000_000 + index,
      tag,
      breakpoints: true,
    }));
    writeFileSync(
      join(folder, 'meta', '_journal.json'),
      JSON.stringify({ version: '7', dialect: 'postgresql', entries }),
    );
  }

  beforeAll(() => {
    mkdirSync(join(folder, 'meta'));
    writeFileSync(
      join(folder, '0000_first.sql'),
      [
        `CREATE SCHEMA "${dataSchema}";`,
        `CREATE TABLE "${dataSchema}"."example" ("id" text PRIMARY KEY);`,
        `INSERT INTO "${dataSchema}"."example" ("id") VALUES ('only-once');`,
      ].join('\n--> statement-breakpoint\n'),
    );
    writeFileSync(
      join(folder, '0001_second.sql'),
      `ALTER TABLE "${dataSchema}"."example" ADD COLUMN "note" text;`,
    );
    writeJournal(['0000_first']);
  });

  afterAll(async () => {
    rmSync(folder, { recursive: true, force: true });
    await query(`drop schema if exists "${dataSchema}" cascade`);
    await query(`drop schema if exists "${recordSchema}" cascade`);
  });

  it('is applied once, however many times the command runs', async () => {
    await runMigrations(url, options);
    await runMigrations(url, options);
    await Promise.all([runMigrations(url, options), runMigrations(url, options)]);

    expect(await appliedMigrations(recordSchema)).toBe(1);
    expect(await query(`select id from "${dataSchema}"."example"`)).toEqual([{ id: 'only-once' }]);
  });

  it('is followed by a later one, which is applied without repeating the first', async () => {
    writeJournal(['0000_first', '0001_second']);
    await runMigrations(url, options);
    await runMigrations(url, options);

    expect(await appliedMigrations(recordSchema)).toBe(2);
    expect(await query(`select id, note from "${dataSchema}"."example"`)).toEqual([
      { id: 'only-once', note: null },
    ]);
  });
});
