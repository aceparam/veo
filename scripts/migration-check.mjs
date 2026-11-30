// The migration check: fails when a change would stop the previous version of
// the API from working against the database, or would rewrite history that a
// database has already applied (design decision 7 of deploy-invite-only-pilot).
//
//   node scripts/migration-check.mjs            (or: pnpm check:migrations)
//
// Going back to the previous version after a bad deploy only works while the
// database still fits that version, and the migrate command applies each
// migration once, by its name: an edited one is skipped where it was already
// applied. So, compared with the main branch:
//
// 1. A migration that is already on main must be exactly as it is there. So
//    must its snapshot. The journal may only gain entries at its end.
// 2. A new migration must only add: it may not drop or rename anything,
//    change a column's type, make an existing column required, or add a
//    required column without a default.
//
// A new migration that has to do one of those things says so itself, in a
// comment line of its own:
//
//     -- cannot-be-undone: <why, and what going back now needs>
//
// With that line the check passes and reports the migration as marked. Going
// back past a marked migration means restoring a backup; the runbook says so.
// The marker does not excuse rule 1: nothing makes editing an applied
// migration safe. Write a new one instead.
//
//   --baseline-ref <ref>     Compare with this git ref. Default: origin/main.
//   --repository <directory> Check this repository instead. Used by the tests.
//
// Exit status: 0 nothing wrong, 1 a rule is broken, 2 the check could not run.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

/** Where drizzle-kit writes migrations, from the repository root. */
export const MIGRATIONS_DIRECTORY = 'apps/api/drizzle';
const JOURNAL = `${MIGRATIONS_DIRECTORY}/meta/_journal.json`;

/** The line a migration carries to say it cannot be undone, with its reason. */
export const MARKER = /^[ \t]*--[ \t]*cannot-be-undone:[ \t]*(\S.*)$/m;

/** The check could not be made at all. Distinct from finding a problem. */
export class CheckError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CheckError';
  }
}

/**
 * SQL with its comments and the contents of its quoted text removed, so that
 * a word inside a comment, a string or a quoted name is never taken for a
 * statement. Strings become `''` and quoted names `"x"`. With `keepNames`
 * the quoted names stay as they are, which is the form shown to a person.
 */
export function withoutCommentsAndText(sql, { keepNames = false } = {}) {
  let result = '';
  let index = 0;
  while (index < sql.length) {
    const two = sql.slice(index, index + 2);
    const one = sql[index];
    if (two === '--') {
      const end = sql.indexOf('\n', index);
      index = end === -1 ? sql.length : end;
    } else if (two === '/*') {
      const end = sql.indexOf('*/', index + 2);
      index = end === -1 ? sql.length : end + 2;
      result += ' ';
    } else if (one === "'" || one === '"') {
      // A doubled quote inside is the quote itself, not the end.
      let end = index + 1;
      while (end < sql.length) {
        if (sql[end] === one && sql[end + 1] === one) end += 2;
        else if (sql[end] === one) break;
        else end += 1;
      }
      if (one === "'") result += "''";
      // A semicolon inside a name would divide the statement in the wrong place.
      else result += keepNames ? `"${sql.slice(index + 1, end).replaceAll(';', ' ')}"` : '"x"';
      index = end + 1;
    } else if (one === '$') {
      // Dollar-quoted text: $$ ... $$ or $tag$ ... $tag$.
      const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(index))?.[0];
      if (tag === undefined) {
        result += one;
        index += 1;
      } else {
        const end = sql.indexOf(tag, index + tag.length);
        result += "''";
        index = end === -1 ? sql.length : end + tag.length;
      }
    } else {
      result += one;
      index += 1;
    }
  }
  return result;
}

/** Splits at commas that are not inside parentheses. */
function splitAtTopLevelCommas(text) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const character of text) {
    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;
    if (character === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += character;
    }
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter((part) => part !== '');
}

const squeeze = (text) => text.replace(/\s+/g, ' ').trim();
const shown = (statement) => (statement.length > 100 ? `${statement.slice(0, 100)}...` : statement);

/**
 * What a migration does that the previous version of the API could not live
 * with, one sentence per statement at fault. The marker is not looked at
 * here.
 */
export function destructiveStatementsIn(sql) {
  const found = [];
  const statements = withoutCommentsAndText(sql).split(';').map(squeeze);
  // The same statements with their names, for the report. Both forms have a
  // semicolon in exactly the same places.
  const withNames = withoutCommentsAndText(sql, { keepNames: true }).split(';').map(squeeze);

  for (const [index, statement] of statements.entries()) {
    if (statement === '') continue;
    const report = (what) => found.push(`${what}: ${shown(withNames[index] ?? statement)}`);

    if (/\bDROP\b/i.test(statement)) report('drops something');
    if (/\bRENAME\b/i.test(statement)) report('renames something');
    if (/\bALTER\s+(COLUMN\s+)?\S+\s+(SET\s+DATA\s+)?TYPE\b/i.test(statement)) {
      report("changes a column's type");
    }
    if (/\bSET\s+NOT\s+NULL\b/i.test(statement)) report('makes an existing column required');

    const alterTable = /^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?\S+\s+(.*)$/i.exec(
      statement,
    );
    if (alterTable) {
      for (const action of splitAtTopLevelCommas(alterTable[1])) {
        // `ADD COLUMN name ...`, or `ADD name ...`, which means the same.
        const addsColumn =
          /^ADD\s+COLUMN\b/i.test(action) ||
          (/^ADD\b/i.test(action) &&
            !/^ADD\s+(CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK|EXCLUDE)\b/i.test(action));
        if (addsColumn && /\bNOT\s+NULL\b/i.test(action) && !/\bDEFAULT\b/i.test(action)) {
          report('adds a required column without a default');
        }
      }
    }
  }
  return found;
}

/** The reason a migration gives for not being reversible, or `null` if it is not marked. */
export function markerIn(sql) {
  return MARKER.exec(sql)?.[1].trim() ?? null;
}

function git(repository, args) {
  return execFileSync('git', args, {
    cwd: repository,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Every file under the migrations directory as it is at a git ref: path to content. */
function migrationsAtRef(repository, ref) {
  try {
    if (ref.startsWith('-')) throw new Error('not a ref');
    git(repository, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  } catch {
    throw new CheckError(
      `"${ref}" is not a git ref in this repository. Fetch it first if it is remote (CI needs the full history).`,
    );
  }
  const files = git(repository, [
    'ls-tree',
    '-r',
    '-z',
    '--name-only',
    ref,
    '--',
    MIGRATIONS_DIRECTORY,
  ])
    .split('\0')
    .filter(Boolean);
  return new Map(files.map((file) => [file, git(repository, ['show', `${ref}:${file}`])]));
}

/** Every file under the migrations directory as it is on disk now: path to content. */
function migrationsNow(repository) {
  const directory = path.join(repository, MIGRATIONS_DIRECTORY);
  if (!existsSync(directory)) return new Map();
  return new Map(
    readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name))
      .sort()
      .map((file) => [
        path.relative(repository, file).replaceAll(path.sep, '/'),
        readFileSync(file, 'utf8'),
      ]),
  );
}

function entriesOf(journal, file) {
  try {
    const entries = JSON.parse(journal).entries;
    if (!Array.isArray(entries)) throw new Error('no entries');
    return entries.map((entry) => JSON.stringify(entry));
  } catch {
    throw new CheckError(`${file} is not a migration journal that can be read.`);
  }
}

/**
 * Compares the migrations of a baseline with the migrations now. Both are
 * maps of path to content. Returns what is wrong and which new migrations
 * are marked.
 */
export function compareMigrations(baseline, current) {
  const problems = [];
  const marked = [];

  for (const [file, before] of baseline) {
    const now = current.get(file);
    if (file === JOURNAL) {
      if (now === undefined) {
        problems.push(`${file} was removed. The migrate command reads it to know what to apply.`);
        continue;
      }
      const was = entriesOf(before, `${file} on the baseline`);
      const is = entriesOf(now, file);
      if (was.some((entry, index) => is[index] !== entry)) {
        problems.push(
          `${file} no longer starts with the entries it has on the baseline. Entries may only be added at the end: the migrate command decides what is already applied from them.`,
        );
      }
    } else if (now === undefined) {
      problems.push(
        `${file} was removed. It is already on the main branch, so a database may have applied it; leave it as it is.`,
      );
    } else if (now !== before) {
      problems.push(
        `${file} was changed. It is already on the main branch, so a database may have applied it, and the migrate command will not apply it again. Put the change in a new migration.`,
      );
    }
  }

  for (const [file, sql] of current) {
    if (baseline.has(file) || !file.endsWith('.sql')) continue;
    const destructive = destructiveStatementsIn(sql);
    if (destructive.length === 0) continue;
    const reason = markerIn(sql);
    if (reason === null) {
      for (const statement of destructive) problems.push(`${file} ${statement}`);
    } else {
      marked.push({ file, reason, statements: destructive });
    }
  }
  return { problems, marked };
}

function main() {
  const { values } = parseArgs({
    options: { 'baseline-ref': { type: 'string' }, repository: { type: 'string' } },
  });
  const repository = path.resolve(values.repository ?? path.join(import.meta.dirname, '..'));
  const ref = values['baseline-ref'] ?? 'origin/main';

  const baseline = migrationsAtRef(repository, ref);
  const current = migrationsNow(repository);
  const { problems, marked } = compareMigrations(baseline, current);

  const added = [...current.keys()].filter((file) => !baseline.has(file) && file.endsWith('.sql'));
  console.log(
    `Compared ${MIGRATIONS_DIRECTORY} with ${ref}: ${baseline.size} file(s) there, ${added.length} new migration(s) here.`,
  );
  for (const { file, reason, statements } of marked) {
    console.log(`\n${file} is marked as one that cannot be undone: ${reason}`);
    for (const statement of statements) console.log(`  - ${statement}`);
    console.log('  Going back past it means restoring a backup.');
  }

  if (problems.length > 0) {
    console.error('\nThe migration check failed:');
    for (const problem of problems) console.error(`- ${problem}`);
    console.error(
      [
        '',
        'The version deployed before this one must keep working against the database, so that',
        'going back is one step. Add the new shape first and remove the old one in a later',
        'change, once nothing uses it. If a new migration truly has to do this, give it a line',
        'of its own that says why:',
        '',
        '    -- cannot-be-undone: <why, and what going back now needs>',
        '',
        'That line does not allow changing a migration that is already on the main branch.',
      ].join('\n'),
    );
    return 1;
  }
  console.log('\nEvery migration on the baseline is unchanged, and every new one only adds.');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main();
  } catch (error) {
    if (!(error instanceof CheckError)) throw error;
    console.error(`The migration check could not run. ${error.message}`);
    process.exitCode = 2;
  }
}
