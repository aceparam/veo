// Tests for the migration check (task 4.4 of deploy-invite-only-pilot), run
// by `pnpm test`. The first groups judge sample migrations; the last builds
// small throwaway git repositories outside this one and runs the command on
// them, as CI does.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import {
  compareMigrations,
  destructiveStatementsIn,
  markerIn,
  MIGRATIONS_DIRECTORY,
  withoutCommentsAndText,
} from './migration-check.mjs';

const script = path.join(import.meta.dirname, 'migration-check.mjs');

// The shape drizzle-kit writes: statements divided by a marker comment.
const statements = (...parts) => parts.join('\n--> statement-breakpoint\n');

const CREATES_TABLES = statements(
  'CREATE TABLE "member" (\n\t"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,\n\t"email" text NOT NULL,\n\tCONSTRAINT "member_email_unique" UNIQUE("email")\n);',
  'CREATE TABLE "session" (\n\t"id" uuid PRIMARY KEY NOT NULL,\n\t"member_id" uuid NOT NULL\n);',
  'ALTER TABLE "session" ADD CONSTRAINT "session_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;',
  'CREATE INDEX "session_member_id_index" ON "session" USING btree ("member_id");',
);

describe('a migration that only adds', () => {
  it('passes: new tables, with required columns, constraints and indexes', () => {
    assert.deepEqual(destructiveStatementsIn(CREATES_TABLES), []);
  });

  it('passes: a new column that may be empty, or that has a default', () => {
    const sql = statements(
      'ALTER TABLE "member" ADD COLUMN "display_name" text;',
      'ALTER TABLE "member" ADD COLUMN "status" text DEFAULT \'active\' NOT NULL;',
      'ALTER TABLE "member" ADD COLUMN "a" integer, ADD COLUMN "b" integer NOT NULL DEFAULT 0;',
      'ALTER TABLE "member" ADD CONSTRAINT "member_status_known" CHECK ("member"."status" in (\'active\', \'suspended\'));',
    );
    assert.deepEqual(destructiveStatementsIn(sql), []);
  });

  it('passes: the words of the rules inside a comment, a string or a quoted name', () => {
    const sql = statements(
      '-- This does not DROP TABLE anything, and does not RENAME a column.',
      '/* ALTER TABLE "member" ALTER COLUMN "email" SET NOT NULL; */',
      'CREATE TABLE "drop_log" ("rename" text, "type" text DEFAULT \'DROP TABLE member; SET NOT NULL\');',
      'INSERT INTO "drop_log" ("rename") VALUES (\'it\'\'s only text: DROP COLUMN\');',
    );
    assert.deepEqual(destructiveStatementsIn(sql), []);
  });
});

describe('a migration the previous version could not live with', () => {
  const cases = [
    ['DROP TABLE "session";', /^drops something/],
    ['DROP TABLE IF EXISTS "session" CASCADE;', /^drops something/],
    ['ALTER TABLE "member" DROP COLUMN "email";', /^drops something/],
    ['ALTER TABLE "member" DROP CONSTRAINT "member_email_unique";', /^drops something/],
    ['DROP INDEX "session_member_id_index";', /^drops something/],
    ['drop table "session";', /^drops something/],
    ['ALTER TABLE "member" RENAME TO "person";', /^renames something/],
    ['ALTER TABLE "member" RENAME COLUMN "email" TO "address";', /^renames something/],
    [
      'ALTER TABLE "member" ALTER COLUMN "email" SET DATA TYPE varchar(64);',
      /^changes a column's type/,
    ],
    ['ALTER TABLE "member" ALTER COLUMN "email" TYPE varchar(64);', /^changes a column's type/],
    [
      'ALTER TABLE "member" ALTER "email" TYPE varchar(64) USING "email"::varchar;',
      /^changes a column's type/,
    ],
    [
      'ALTER TABLE "member" ALTER COLUMN "display_name" SET NOT NULL;',
      /^makes an existing column required/,
    ],
    [
      'ALTER TABLE "member" ADD COLUMN "display_name" text NOT NULL;',
      /^adds a required column without a default/,
    ],
    [
      'ALTER TABLE "member" ADD "display_name" text NOT NULL;',
      /^adds a required column without a default/,
    ],
    [
      'ALTER TABLE "member"\n\tADD COLUMN "a" integer DEFAULT 0 NOT NULL,\n\tADD COLUMN "b" numeric(10, 2) NOT NULL;',
      /^adds a required column without a default/,
    ],
  ];

  for (const [sql, said] of cases) {
    it(`is found: ${sql.replaceAll(/\s+/g, ' ')}`, () => {
      const found = destructiveStatementsIn(sql);
      assert.equal(found.length, 1, JSON.stringify(found));
      assert.match(found[0], said);
    });
  }

  it('is found among statements that are fine, and each one is reported', () => {
    const sql = statements(
      CREATES_TABLES,
      'ALTER TABLE "member" DROP COLUMN "email";',
      'ALTER TABLE "session" RENAME TO "sessions";',
    );
    const found = destructiveStatementsIn(sql);
    assert.equal(found.length, 2);
    assert.match(found[0], /^drops something: ALTER TABLE "member" DROP COLUMN "email"/);
    assert.match(found[1], /^renames something/);
  });

  it('is not hidden by a comment that only looks like the end of one', () => {
    assert.equal(destructiveStatementsIn('SELECT \'--\'; DROP TABLE "member";').length, 1);
    assert.equal(destructiveStatementsIn('SELECT "a--b"; DROP TABLE "member";').length, 1);
    assert.equal(destructiveStatementsIn('SELECT \'/*\'; DROP TABLE "member"; -- */').length, 1);
  });
});

describe('reading a migration', () => {
  it('removes comments and the contents of quoted text', () => {
    assert.equal(
      withoutCommentsAndText(
        'SELECT \'a;b\', "c;d" -- e;f\nFROM t /* g;h */ WHERE $$i;j$$ = $tag$k$tag$;',
      ),
      "SELECT '', \"x\" \nFROM t   WHERE '' = '';",
    );
  });

  it('keeps quoted names for the report, and still does not read them as statements', () => {
    assert.equal(
      withoutCommentsAndText('ALTER TABLE "drop;table" ADD COLUMN "rename" text;', {
        keepNames: true,
      }),
      'ALTER TABLE "drop table" ADD COLUMN "rename" text;',
    );
    assert.deepEqual(
      destructiveStatementsIn('ALTER TABLE "drop;table" ADD COLUMN "rename" text;'),
      [],
    );
    assert.deepEqual(destructiveStatementsIn('SELECT 1; ALTER TABLE "a;b" DROP COLUMN "c";'), [
      'drops something: ALTER TABLE "a b" DROP COLUMN "c"',
    ]);
  });

  it('finds the marker only as a line of its own, with a reason', () => {
    assert.equal(
      markerIn('-- cannot-be-undone: the column is unused since 0.4.0\nDROP TABLE "x";'),
      'the column is unused since 0.4.0',
    );
    assert.equal(markerIn('  --   cannot-be-undone:   reason here  \n'), 'reason here');
    assert.equal(markerIn('-- cannot-be-undone:\nDROP TABLE "x";'), null);
    assert.equal(markerIn('-- cannot-be-undone\nDROP TABLE "x";'), null);
    assert.equal(markerIn('DROP TABLE "x"; -- cannot-be-undone: at the end of a statement'), null);
    assert.equal(markerIn("SELECT 'cannot-be-undone: in a string';"), null);
  });
});

describe('comparing with the baseline', () => {
  const journal = (...tags) =>
    JSON.stringify({
      version: '7',
      dialect: 'postgresql',
      entries: tags.map((tag, idx) => ({
        idx,
        version: '7',
        when: 1000 + idx,
        tag,
        breakpoints: true,
      })),
    });
  const file = (name) => `${MIGRATIONS_DIRECTORY}/${name}`;
  const baseline = new Map([
    [file('0000_first.sql'), CREATES_TABLES],
    [file('meta/0000_snapshot.json'), '{"id":"one"}'],
    [file('meta/_journal.json'), journal('0000_first')],
  ]);

  it('passes when nothing changed', () => {
    assert.deepEqual(compareMigrations(baseline, new Map(baseline)), { problems: [], marked: [] });
  });

  it('passes a new migration that only adds, with its journal entry and snapshot', () => {
    const current = new Map(baseline)
      .set(file('0001_second.sql'), 'ALTER TABLE "member" ADD COLUMN "display_name" text;')
      .set(file('meta/0001_snapshot.json'), '{"id":"two"}')
      .set(file('meta/_journal.json'), journal('0000_first', '0001_second'));
    assert.deepEqual(compareMigrations(baseline, current).problems, []);
  });

  it('fails when a migration that is on the baseline was changed, however little', () => {
    const current = new Map(baseline).set(file('0000_first.sql'), `${CREATES_TABLES}\n`);
    const { problems } = compareMigrations(baseline, current);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /0000_first\.sql was changed/);
  });

  it('fails when a migration that is on the baseline was removed', () => {
    const current = new Map(baseline);
    current.delete(file('0000_first.sql'));
    assert.match(compareMigrations(baseline, current).problems[0], /0000_first\.sql was removed/);
  });

  it('fails when a changed migration carries the marker: the marker is for new ones', () => {
    const current = new Map(baseline).set(
      file('0000_first.sql'),
      `-- cannot-be-undone: trying to excuse an edit\n${CREATES_TABLES}`,
    );
    assert.equal(compareMigrations(baseline, current).problems.length, 1);
  });

  it('fails when the journal lost, reordered or rewrote an entry', () => {
    for (const rewritten of [
      journal(),
      journal('0001_second', '0000_first'),
      journal('0000_renamed'),
      journal('0000_first').replace('1000', '2000'),
    ]) {
      const current = new Map(baseline).set(file('meta/_journal.json'), rewritten);
      const { problems } = compareMigrations(baseline, current);
      assert.equal(problems.length, 1, rewritten);
      assert.match(problems[0], /_journal\.json no longer starts with the entries/);
    }
  });

  it('fails for a new migration that drops a column, and names the file and the statement', () => {
    const current = new Map(baseline).set(
      file('0001_second.sql'),
      'ALTER TABLE "member" DROP COLUMN "email";',
    );
    const { problems, marked } = compareMigrations(baseline, current);
    assert.deepEqual(marked, []);
    assert.equal(problems.length, 1);
    assert.match(
      problems[0],
      /0001_second\.sql drops something: ALTER TABLE "member" DROP COLUMN "email"/,
    );
  });

  it('passes a new destructive migration that is marked, and reports it', () => {
    const current = new Map(baseline).set(
      file('0001_second.sql'),
      '-- cannot-be-undone: nothing has read this column since 0.4.0\nALTER TABLE "member" DROP COLUMN "email";',
    );
    const { problems, marked } = compareMigrations(baseline, current);
    assert.deepEqual(problems, []);
    assert.equal(marked.length, 1);
    assert.equal(marked[0].reason, 'nothing has read this column since 0.4.0');
  });

  it('treats the first migration as new when the baseline has none', () => {
    const empty = new Map([[file('meta/_journal.json'), journal()]]);
    assert.deepEqual(compareMigrations(empty, baseline).problems, []);
    assert.deepEqual(compareMigrations(new Map(), baseline).problems, []);
  });
});

describe('the migration check command', () => {
  const repositories = [];
  afterEach(() => {
    for (const repository of repositories.splice(0)) {
      rmSync(repository, { recursive: true, force: true });
    }
  });

  function git(repository, ...args) {
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.test',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: repository, stdio: 'pipe' },
    );
  }

  const write = (repository, name, content) => {
    const target = path.join(repository, MIGRATIONS_DIRECTORY, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };

  /** A repository whose `main` branch holds the given migrations, checked out on a new branch. */
  function repositoryWith(migrations) {
    const repository = mkdtempSync(path.join(tmpdir(), 'migration-check-test-'));
    repositories.push(repository);
    git(repository, 'init', '--quiet', '--initial-branch=main');
    writeFileSync(path.join(repository, 'README.md'), '# A test repository\n');
    for (const [name, content] of Object.entries(migrations)) write(repository, name, content);
    git(repository, 'add', '.');
    git(repository, 'commit', '--quiet', '-m', 'Baseline');
    git(repository, 'checkout', '--quiet', '-b', 'change');
    return repository;
  }

  function check(repository, ref = 'main') {
    const result = spawnSync(
      process.execPath,
      [script, '--repository', repository, '--baseline-ref', ref],
      { encoding: 'utf8' },
    );
    return { status: result.status, output: result.stdout + result.stderr };
  }

  it('passes a first migration that is not on main yet', () => {
    const repository = repositoryWith({});
    write(repository, '0000_first.sql', CREATES_TABLES);

    const { status, output } = check(repository);

    assert.equal(status, 0, output);
    assert.match(output, /1 new migration\(s\) here/);
  });

  it('fails on a deliberately destructive migration', () => {
    const repository = repositoryWith({ '0000_first.sql': CREATES_TABLES });
    write(repository, '0001_destroy.sql', 'DROP TABLE "session";\n');

    const { status, output } = check(repository);

    assert.equal(status, 1, output);
    assert.match(output, /0001_destroy\.sql drops something: DROP TABLE "session"/);
    assert.match(output, /cannot-be-undone/);
  });

  it('passes the same migration once it is marked, and says that it is', () => {
    const repository = repositoryWith({ '0000_first.sql': CREATES_TABLES });
    write(
      repository,
      '0001_destroy.sql',
      '-- cannot-be-undone: sessions moved to another table in 0001\nDROP TABLE "session";\n',
    );

    const { status, output } = check(repository);

    assert.equal(status, 0, output);
    assert.match(
      output,
      /0001_destroy\.sql is marked as one that cannot be undone: sessions moved/,
    );
    assert.match(output, /restoring a backup/);
  });

  it('fails when a migration that is on main was edited, committed or not', () => {
    const repository = repositoryWith({ '0000_first.sql': CREATES_TABLES });
    write(
      repository,
      '0000_first.sql',
      CREATES_TABLES.replace('"email" text', '"email" varchar(320)'),
    );

    assert.equal(check(repository).status, 1);
    git(repository, 'add', '.');
    git(repository, 'commit', '--quiet', '-m', 'Edit an applied migration');
    const { status, output } = check(repository);

    assert.equal(status, 1, output);
    assert.match(output, /0000_first\.sql was changed/);
  });

  it('says so, with its own exit status, when the baseline cannot be found', () => {
    const { status, output } = check(repositoryWith({}), 'origin/no-such-branch');
    assert.equal(status, 2, output);
    assert.match(output, /could not run/);
  });
});
