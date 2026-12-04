import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
import { serviceEnvironment } from './support/environment.ts';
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
    const service = await startService({ ...serviceEnvironment, DATABASE_URL: url });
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

  /** 1 January 2100, as the migration tool writes a time. */
  const PROBE_WHEN = 4_102_444_800_000;

  function repositoryMigrations(): number {
    const journal = JSON.parse(
      readFileSync(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'),
    ) as { entries: unknown[] };
    return journal.entries.length;
  }

  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it('applies the migrations in the repository, and again with nothing to do', async () => {
    await migrateTestSchema();
    await migrateTestSchema();
    expect(MIGRATIONS_FOLDER).toMatch(/drizzle$/);
  });

  it('puts the real tables in the file’s schema, with every foreign key pointing inside it', async () => {
    await migrateTestSchema();

    const tables = await query<{ name: string }>(
      sharedTestDatabaseUrl(),
      'select table_name as name from information_schema.tables where table_schema = $1 order by 1',
      [schema],
    );
    expect(tables.map((row) => row.name)).toEqual(
      expect.arrayContaining(['agreement', 'invitation', 'member', 'session', 'sign_in_code']),
    );

    const keys = await query<{ name: string; from_schema: string; to_schema: string }>(
      sharedTestDatabaseUrl(),
      `select key.conname as name,
              source.relnamespace::regnamespace::text as from_schema,
              target.relnamespace::regnamespace::text as to_schema
         from pg_constraint key
         join pg_class source on source.oid = key.conrelid
         join pg_class target on target.oid = key.confrelid
        where key.contype = 'f' and source.relnamespace::regnamespace::text = $1
        order by 1`,
      [schema],
    );
    expect(keys.map((key) => key.name)).toEqual([
      'agreement_member_id_member_id_fk',
      'former_member_notice_closed_account_id_closed_account_id_fk',
      'invitation_used_by_member_id_member_id_fk',
      'member_notice_member_id_member_id_fk',
      'profile_hold_member_id_member_id_fk',
      'profile_member_id_member_id_fk',
      'session_member_id_member_id_fk',
      'sign_in_code_invitation_id_invitation_id_fk',
    ]);
    for (const key of keys) expect(key.to_schema).toBe(schema);

    // A row here is not a row anywhere else: the shared schema has the same
    // table and does not see it.
    const email = `isolation-${randomBytes(4).toString('hex')}@example.com`;
    await query(url, `insert into "member" (email, created_at) values ($1, now())`, [email]);
    expect(await query(url, 'select email from "member" where email = $1', [email])).toEqual([
      { email },
    ]);
    const elsewhere = await query<{ count: string }>(
      sharedTestDatabaseUrl(),
      `select count(*) as count from information_schema.tables where table_schema = 'public' and table_name = 'member'`,
    );
    if (Number(elsewhere[0]?.count) === 1) {
      expect(
        await query(sharedTestDatabaseUrl(), 'select 1 from "public"."member" where email = $1', [
          email,
        ]),
      ).toEqual([]);
    }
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
          // Later than any real migration: the tool applies only what is
          // newer than the last one it recorded.
          { idx: 0, version: '7', when: PROBE_WHEN, tag: '0000_probe', breakpoints: true },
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
    // The repository's own migrations, applied above, and this one.
    expect(Number(applied[0]?.count)).toBe(repositoryMigrations() + 1);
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
