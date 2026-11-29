import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { apiPaths } from '@app/contract';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';

import { MIGRATIONS_FOLDER } from '../src/modules/database/index.ts';
import {
  createTestDatabase,
  createTestSchema,
  dropAbandonedTestSchemas,
  dropTestSchema,
  migrateTestSchema,
  sharedTestDatabaseUrl,
  testDatabaseUrl,
  testSchemaName,
} from './support/database.ts';
import { startService } from './support/process.ts';

// Test files run at the same moment against one database. Each has a schema
// of its own, so what one file stores another never sees.

async function query<Row extends Record<string, unknown>>(
  url: string,
  text: string,
  values: readonly unknown[] = [],
): Promise<Row[]> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<Row>(text, [...values])).rows;
  } finally {
    await client.end();
  }
}

/** The schemas that hold a table of this name. */
async function schemasHolding(table: string): Promise<string[]> {
  const rows = await query<{ schema: string }>(
    sharedTestDatabaseUrl(),
    'select table_schema as schema from information_schema.tables where table_name = $1',
    [table],
  );
  return rows.map((row) => row.schema).sort();
}

describe("a test file's database schema", () => {
  const schema = testSchemaName();
  const url = testDatabaseUrl();

  it('is its own, not the one every connection shares', async () => {
    expect(schema).toMatch(/^test_[0-9a-z]+_[0-9a-f]{8}$/);
    expect(await query(url, 'select current_schema() as schema')).toEqual([{ schema }]);
    expect(await query(sharedTestDatabaseUrl(), 'select current_schema() as schema')).toEqual([
      { schema: 'public' },
    ]);
  });

  it('starts empty', async () => {
    const tables = await query(
      sharedTestDatabaseUrl(),
      'select table_name from information_schema.tables where table_schema = $1',
      [schema],
    );
    expect(tables).toEqual([]);
  });

  it('is where a table named without a schema is created and found', async () => {
    const table = `probe_${randomBytes(4).toString('hex')}`;
    await query(url, `create table "${table}" (id text primary key)`);
    await query(url, `insert into "${table}" (id) values ('mine')`);

    expect(await schemasHolding(table)).toEqual([schema]);
    expect(await query(url, `select id from "${table}"`)).toEqual([{ id: 'mine' }]);
  });

  it('keeps its rows apart from another file using the same table name', async () => {
    const table = `shared_name_${randomBytes(4).toString('hex')}`;
    await query(url, `create table "${table}" (id text primary key)`);
    await query(url, `insert into "${table}" (id) values ('this file')`);

    // What a second test file gets: a schema made the same way, at the same time.
    const mine = process.env.TEST_DATABASE_SCHEMA;
    const other = await createTestSchema();
    try {
      const otherUrl = testDatabaseUrl();
      expect(other).not.toBe(schema);
      await query(otherUrl, `create table "${table}" (id text primary key)`);
      await query(otherUrl, `insert into "${table}" (id) values ('the other file')`);

      expect(await query(otherUrl, `select id from "${table}"`)).toEqual([
        { id: 'the other file' },
      ]);
      expect(await query(url, `select id from "${table}"`)).toEqual([{ id: 'this file' }]);
      expect(await schemasHolding(table)).toEqual([other, schema].sort());
    } finally {
      await dropTestSchema(other);
      process.env.TEST_DATABASE_SCHEMA = mine;
    }
    expect(await schemasHolding(table)).toEqual([schema]);
  });

  it("is used by the service's own database access", async () => {
    const database = createTestDatabase();
    try {
      const result = await database.db.execute<{ schema: string }>(
        sql`select current_schema() as schema`,
      );
      expect(result.rows).toEqual([{ schema }]);
      expect(await database.isReachable()).toBe(true);
    } finally {
      await database.close();
    }
  });

  it('is accepted by the real service as its database', async () => {
    const service = await startService({
      DATABASE_URL: url,
      CORS_ALLOWED_ORIGINS: 'https://member.example.test',
      MINIMUM_VERSION_ANDROID: '1.0.0',
      MINIMUM_VERSION_IOS: '1.0.0',
    });
    try {
      const ready = await fetch(`${service.baseUrl}${apiPaths.readiness}`);
      expect(ready.status).toBe(200);
    } finally {
      expect((await service.stop()).exitCode).toBe(0);
    }
  });
});

describe('creating the tables in a test file', () => {
  const schema = testSchemaName();
  const url = testDatabaseUrl();
  const suffix = randomBytes(4).toString('hex');
  const parent = `parent_${suffix}`;
  const child = `child_${suffix}`;
  const folder = mkdtempSync(join(tmpdir(), 'api-isolation-migrations-'));

  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it('applies the migrations in the repository, and again with nothing to do', async () => {
    await migrateTestSchema();
    await migrateTestSchema();
    expect(MIGRATIONS_FOLDER).toMatch(/drizzle$/);
  });

  // The statements are written the way drizzle-kit writes them: names without
  // a schema, except the target of a foreign key, which it places in "public".
  it('puts every table in the file’s schema, including the target of a foreign key', async () => {
    mkdirSync(join(folder, 'meta'));
    writeFileSync(
      join(folder, 'meta', '_journal.json'),
      JSON.stringify({
        version: '7',
        dialect: 'postgresql',
        entries: [
          { idx: 0, version: '7', when: 1_700_000_000_000, tag: '0000_probe', breakpoints: true },
        ],
      }),
    );
    writeFileSync(
      join(folder, '0000_probe.sql'),
      [
        `CREATE TABLE "${parent}" ("id" uuid PRIMARY KEY NOT NULL);`,
        `CREATE TABLE "${child}" ("id" uuid PRIMARY KEY NOT NULL, "parent_id" uuid NOT NULL);`,
        `ALTER TABLE "${child}" ADD CONSTRAINT "${child}_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."${parent}"("id") ON DELETE cascade ON UPDATE no action;`,
      ].join('\n--> statement-breakpoint\n'),
    );

    await migrateTestSchema({ migrationsFolder: folder });

    expect(await schemasHolding(parent)).toEqual([schema]);
    expect(await schemasHolding(child)).toEqual([schema]);
    const targets = await query<{ target_schema: string }>(
      sharedTestDatabaseUrl(),
      `select target.relnamespace::regnamespace::text as target_schema
         from pg_constraint key join pg_class target on target.oid = key.confrelid
        where key.conname = $1`,
      [`${child}_parent_fk`],
    );
    expect(targets).toEqual([{ target_schema: schema }]);

    // The key works: a child cannot name a parent that is not there.
    await expect(
      query(
        url,
        `insert into "${child}" (id, parent_id) values (gen_random_uuid(), gen_random_uuid())`,
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it('keeps its own record of what was applied, so running again changes nothing', async () => {
    await migrateTestSchema({ migrationsFolder: folder });
    await Promise.all([
      migrateTestSchema({ migrationsFolder: folder }),
      migrateTestSchema({ migrationsFolder: folder }),
    ]);

    expect(await schemasHolding('__drizzle_migrations')).toContain(schema);
    const applied = await query<{ count: string }>(
      url,
      'select count(*) as count from "__drizzle_migrations"',
    );
    expect(Number(applied[0]?.count)).toBe(1);
  });
});

describe('schemas left behind by a run that was stopped', () => {
  it('are removed once they are more than an hour old, and no others', async () => {
    const shared = sharedTestDatabaseUrl();
    const hex = randomBytes(4).toString('hex');
    const twoHoursAgo = Math.floor(Date.now() / 1000) - 2 * 60 * 60;
    const abandoned = `test_${twoHoursAgo.toString(36)}_${hex}`;
    const unrelated = `testing_${hex}`;
    await query(shared, `create schema "${abandoned}"`);
    await query(shared, `create schema "${unrelated}"`);
    try {
      const removed = await dropAbandonedTestSchemas(shared);

      expect(removed).toContain(abandoned);
      expect(removed).not.toContain(testSchemaName());
      const left = await query<{ name: string }>(
        shared,
        'select nspname as name from pg_namespace where nspname = any($1)',
        [[abandoned, unrelated, testSchemaName()]],
      );
      expect(left.map((row) => row.name).sort()).toEqual([unrelated, testSchemaName()].sort());
    } finally {
      await query(shared, `drop schema if exists "${abandoned}" cascade`);
      await query(shared, `drop schema if exists "${unrelated}" cascade`);
    }
  });
});
