import { fileURLToPath } from 'node:url';

import { sql } from 'drizzle-orm';
import type { NodePgDatabase, NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client, Pool } from 'pg';

/** How long connecting, or the readiness query, may take before it counts as unreachable. */
export const DATABASE_TIMEOUT_MS = 2000;

/** The SQL migrations and their journal, written by `drizzle-kit generate`. */
export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../../drizzle', import.meta.url));

/**
 * Taken for the length of a migration run, so two instances starting at the
 * same moment apply migrations one after the other instead of colliding.
 */
const MIGRATION_LOCK_KEY = 4_815_162_342;

export interface DatabaseOptions {
  /** Postgres connection string. */
  readonly url: string;
  /** Replaces `DATABASE_TIMEOUT_MS`. For tests. */
  readonly timeoutMs?: number;
  /**
   * Told when a connection fails, with a short reason such as `ECONNREFUSED`
   * and never the connection string.
   */
  readonly onConnectionProblem?: (reason: string) => void;
  /**
   * Told the text of every statement as it is sent, without its values. For
   * tests that check which work a request does.
   */
  readonly onStatement?: (text: string) => void;
}

/** Typed queries on the connection pool. Modules use this for their own tables only. */
export type Db = NodePgDatabase;

/**
 * What a query can be run on: the pool, or a transaction that is open. A
 * module function takes this, so the caller decides whether it is part of a
 * transaction.
 */
export type Executor = PgDatabase<NodePgQueryResultHKT, Record<string, never>>;

export interface Database {
  /** Typed queries. Modules use this for their own tables only. */
  readonly db: Db;
  /** Whether a query reaches the database right now. Never throws. */
  isReachable(): Promise<boolean>;
  /** Closes every connection. Call once, when the service stops. */
  close(): Promise<void>;
}

function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code !== '' ? code : undefined;
}

/**
 * A short, safe description of a failure: its error code, such as
 * `ECONNREFUSED`, if it or its cause has one, else its name. Never the
 * message, which can hold query text.
 */
function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  return codeOf(error) ?? codeOf(error.cause) ?? error.name;
}

/**
 * Opens the connection pool. Nothing connects until the first query, so the
 * service starts, and reports itself as running, while the database is down.
 */
export function createDatabase(options: DatabaseOptions): Database {
  const timeoutMs = options.timeoutMs ?? DATABASE_TIMEOUT_MS;
  const pool = new Pool({
    connectionString: options.url,
    connectionTimeoutMillis: timeoutMs,
  });
  // Without a listener, an error on an idle connection would stop the process.
  pool.on('error', (error) => options.onConnectionProblem?.(reasonOf(error)));

  const { onStatement } = options;
  const db = drizzle({
    client: pool,
    ...(onStatement ? { logger: { logQuery: (text: string) => onStatement(text) } } : {}),
  });

  return {
    db,
    async isReachable() {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      });
      // If the timeout wins, the query is left to finish or fail on its own.
      const query = db.execute(sql`select 1`);
      query.catch(() => undefined);
      try {
        await Promise.race([query, timeout]);
        return true;
      } catch (error) {
        options.onConnectionProblem?.(reasonOf(error));
        return false;
      } finally {
        clearTimeout(timer);
      }
    },
    close: () => pool.end(),
  };
}

export interface MigrationOptions {
  /** Replaces `MIGRATIONS_FOLDER`. For tests. */
  readonly migrationsFolder?: string;
  /** The schema holding the record of applied migrations. For tests. */
  readonly migrationsSchema?: string;
}

/**
 * Applies every migration that has not been applied yet. Running it again
 * changes nothing, and it succeeds when there are no migrations at all.
 */
export async function runMigrations(url: string, options: MigrationOptions = {}): Promise<void> {
  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: DATABASE_TIMEOUT_MS,
  });
  await client.connect();
  try {
    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await migrate(drizzle({ client }), {
      migrationsFolder: options.migrationsFolder ?? MIGRATIONS_FOLDER,
      ...(options.migrationsSchema ? { migrationsSchema: options.migrationsSchema } : {}),
    });
  } finally {
    // Closing the connection also releases the lock.
    await client.end();
  }
}
