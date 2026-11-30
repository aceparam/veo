import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client } from 'pg';

import type { Database } from '../../src/modules/database/index.ts';
import {
  createDatabase,
  MIGRATIONS_FOLDER,
  runMigrations,
} from '../../src/modules/database/index.ts';

// Every test file works in a Postgres schema of its own, inside the one test
// database, so files that run at the same moment cannot see or disturb each
// other's rows. `isolated-schema.ts` creates the schema before the file runs
// and drops it afterwards; the functions here are how a test reaches it.

/** Set by `isolated-schema.ts` to the schema of the test file that is running. */
const SCHEMA_VARIABLE = 'TEST_DATABASE_SCHEMA';

/** `test_<when it was created>_<random>`. The time lets a later run clear away what a stopped run left. */
const SCHEMA_NAME = /^test_([0-9a-z]+)_[0-9a-f]{8}$/;

/** A schema older than this belongs to a run that was stopped before it could tidy up. */
const ABANDONED_AFTER_SECONDS = 60 * 60;

const nowInSeconds = () => Math.floor(Date.now() / 1000);

/**
 * The test database as it is configured, with no schema chosen: a connection
 * made with it works in `public`, which every test file shares. Use it only
 * for what is about the database as a whole, such as the migrate command.
 * Tests that read or write rows use `testDatabaseUrl()`.
 */
export function sharedTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set');
  return url;
}

/** The schema that belongs to the test file that is running. */
export function testSchemaName(): string {
  const schema = process.env[SCHEMA_VARIABLE];
  if (!schema || !SCHEMA_NAME.test(schema)) {
    throw new Error(
      'This test file has no database schema. It is created by test/support/isolated-schema.ts, which vitest.config.ts lists under setupFiles.',
    );
  }
  return schema;
}

/**
 * The connection string for the running test file: the test database, with
 * every connection working in the file's own schema. Give it to anything that
 * takes a database URL: `createDatabase`, the service, a command.
 *
 * The schema is chosen by the connection itself (`search_path`), so the code
 * under test runs unchanged: a table it names without a schema is found in,
 * and created in, this file's schema and no other.
 */
export function testDatabaseUrl(): string {
  const url = new URL(sharedTestDatabaseUrl());
  url.searchParams.set('options', `-c search_path=${testSchemaName()}`);
  return url.toString();
}

async function withClient<Result>(
  url: string,
  work: (client: Client) => Promise<Result>,
): Promise<Result> {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 3000 });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** Creates an empty schema for one test file and makes it the file's schema. */
export async function createTestSchema(): Promise<string> {
  const schema = `test_${nowInSeconds().toString(36)}_${randomBytes(4).toString('hex')}`;
  try {
    await withClient(sharedTestDatabaseUrl(), (client) =>
      client.query(`create schema "${schema}"`),
    );
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    throw new Error(
      `A schema for this test file could not be created in the test database (${typeof code === 'string' ? code : 'no connection'}). The role in TEST_DATABASE_URL must own the database or be allowed to create schemas in it; see apps/api/README.md.`,
      { cause: error },
    );
  }
  process.env[SCHEMA_VARIABLE] = schema;
  return schema;
}

/** Removes a test file's schema and everything in it. */
export async function dropTestSchema(schema: string): Promise<void> {
  if (!SCHEMA_NAME.test(schema)) throw new Error(`"${schema}" is not a test schema`);
  await withClient(sharedTestDatabaseUrl(), (client) =>
    client.query(`drop schema if exists "${schema}" cascade`),
  );
  if (process.env[SCHEMA_VARIABLE] === schema) delete process.env[SCHEMA_VARIABLE];
}

/**
 * Removes test schemas left behind by a run that was stopped before it could
 * drop them. Only schemas more than an hour old are removed, so a second run
 * that is in progress against the same database keeps its own.
 */
export async function dropAbandonedTestSchemas(url: string): Promise<string[]> {
  return withClient(url, async (client) => {
    const found = await client.query<{ name: string }>(
      `select nspname as name from pg_namespace where nspname like 'test\\_%'`,
    );
    const abandoned = found.rows
      .map((row) => row.name)
      .filter((name) => {
        const created = SCHEMA_NAME.exec(name)?.[1];
        return (
          created !== undefined &&
          nowInSeconds() - Number.parseInt(created, 36) > ABANDONED_AFTER_SECONDS
        );
      });
    for (const name of abandoned) await client.query(`drop schema if exists "${name}" cascade`);
    return abandoned;
  });
}

/**
 * A copy of a migrations folder in which every table, type and key that the
 * SQL places in `public` is placed in `schema` instead.
 *
 * drizzle-kit writes most names without a schema, and those already follow
 * the connection. It writes a few with one, a foreign key's target among
 * them (`REFERENCES "public"."member"`), and those would otherwise point out
 * of the test file's schema into the shared one.
 */
function migrationsFor(schema: string, folder: string): string {
  const copy = mkdtempSync(join(tmpdir(), 'api-test-migrations-'));
  mkdirSync(join(copy, 'meta'));
  writeFileSync(
    join(copy, 'meta', '_journal.json'),
    readFileSync(join(folder, 'meta', '_journal.json')),
  );
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.sql'))) {
    const sql = readFileSync(join(folder, file), 'utf8');
    writeFileSync(join(copy, file), sql.replaceAll('"public".', `"${schema}".`));
  }
  return copy;
}

export interface TestMigrationOptions {
  /** Replaces the repository's migrations. For tests of this helper. */
  readonly migrationsFolder?: string;
}

/**
 * Creates the tables in the running test file's schema by applying the
 * repository's migrations to it. Call it in `beforeAll` in a file that needs
 * tables. The record of what was applied is kept in the same schema, so it
 * is as separate as the tables are. Running it again changes nothing.
 */
export async function migrateTestSchema(options: TestMigrationOptions = {}): Promise<void> {
  const schema = testSchemaName();
  const folder = migrationsFor(schema, options.migrationsFolder ?? MIGRATIONS_FOLDER);
  try {
    await runMigrations(testDatabaseUrl(), { migrationsFolder: folder, migrationsSchema: schema });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** The service's own database access, working in the running test file's schema. Close it when done. */
export function createTestDatabase(): Database {
  return createDatabase({ url: testDatabaseUrl() });
}

let fileDatabase: Database | undefined;

/**
 * The one database access a test file shares, working in the file's schema.
 * It is opened on first use and closed by `isolated-schema.ts` when the file
 * has finished, so a test never closes it.
 */
export function fileTestDatabase(): Database {
  fileDatabase ??= createTestDatabase();
  return fileDatabase;
}

/** Closes what `fileTestDatabase` opened, if anything. */
export async function closeFileTestDatabase(): Promise<void> {
  const database = fileDatabase;
  fileDatabase = undefined;
  await database?.close();
}
