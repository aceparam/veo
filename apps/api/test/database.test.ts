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

  it('applies with no tables defined, and again with nothing to do', async () => {
    await runMigrations(url);
    const afterFirst = await appliedMigrations();
    await runMigrations(url);
    expect(await appliedMigrations()).toBe(afterFirst);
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

// With no tables there is nothing for a second run to get wrong, so this
// applies one real migration from a temporary folder. Everything it creates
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
