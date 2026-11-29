// The dependency licence check.
//
//   node scripts/licence-check.mjs          (or: pnpm check:licences)
//
// Asks pnpm for the licence of every installed dependency of every workspace,
// and fails if one is not allowed by scripts/licence-policy.mjs.
//
// Dependencies are checked in two groups. "Production" is everything reached
// through the `dependencies` of an application or package: what the API runs
// on and what the web and mobile builds are made from, including the build
// tools those frameworks bring. "Development" is what is reached only through
// `devDependencies`: test and lint tooling that is in no build.
//
//   --production <file> --development <file>
//       Check these listings (the JSON `pnpm licenses list --json` prints)
//       instead of asking pnpm. Used by the tests.
//
// Exit status: 0 every licence is allowed, 1 at least one is not, 2 the check
// could not run.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import * as defaultPolicy from './licence-policy.mjs';

const root = path.join(import.meta.dirname, '..');

/**
 * Whether an SPDX licence expression is satisfied, given a test for a single
 * licence. `A OR B` lets the user choose, so one acceptable side is enough;
 * `A AND B` applies both. An expression that cannot be read is not satisfied.
 */
export function satisfies(expression, isAcceptable) {
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let position = 0;

  function term() {
    const token = tokens[position];
    if (token === undefined) throw new SyntaxError('unexpected end');
    position += 1;
    if (token === '(') {
      const inner = either();
      if (tokens[position] !== ')') throw new SyntaxError('missing )');
      position += 1;
      return inner;
    }
    if (token === ')' || /^(OR|AND|WITH)$/i.test(token)) throw new SyntaxError(token);
    // "GPL-2.0 WITH Classpath-exception-2.0" is judged as the licence it modifies.
    if (/^WITH$/i.test(tokens[position] ?? '')) position += 2;
    return isAcceptable(token);
  }
  function both() {
    let result = term();
    while (/^AND$/i.test(tokens[position] ?? '')) {
      position += 1;
      result = term() && result;
    }
    return result;
  }
  function either() {
    let result = both();
    while (/^OR$/i.test(tokens[position] ?? '')) {
      position += 1;
      result = both() || result;
    }
    return result;
  }

  try {
    const result = either();
    return position === tokens.length ? result : false;
  } catch {
    return false;
  }
}

/** The single licences an expression mentions. */
function licencesIn(expression) {
  return expression.split(/[\s()]+/).filter((token) => token && !/^(OR|AND|WITH)$/i.test(token));
}

/** Flattens pnpm's listing (licence -> packages) into one entry per package version. */
function packagesIn(listing) {
  return Object.entries(listing).flatMap(([licence, packages]) =>
    packages.flatMap((entry) =>
      (entry.versions?.length ? entry.versions : ['unknown version']).map((version) => ({
        name: entry.name,
        label: `${entry.name}@${version}`,
        licence: entry.license ?? licence,
      })),
    ),
  );
}

function exceptionFor(name, exceptions) {
  return exceptions.find((exception) =>
    exception.package.endsWith('*')
      ? name.startsWith(exception.package.slice(0, -1))
      : name === exception.package,
  );
}

/**
 * Judges two listings against a policy. Returns the problems found, the
 * exceptions that were needed, and the exceptions that match nothing.
 */
export function evaluate({ production, development }, policy = defaultPolicy) {
  const permitted = new Set([...policy.allowedLicences, ...Object.keys(policy.equivalentLicences)]);
  const isDenied = (licence) => policy.deniedLicences.test(licence);
  const isPermitted = (licence) => permitted.has(licence) && !isDenied(licence);

  const violations = [];
  const exceptionsUsed = new Map();
  const chosen = [];
  const counts = {};

  const inProduction = new Set(packagesIn(production).map((entry) => entry.label));
  const groups = [
    ['production', packagesIn(production)],
    // A package version reached both ways is judged once, as production.
    ['development', packagesIn(development).filter((entry) => !inProduction.has(entry.label))],
  ];

  for (const [group, packages] of groups) {
    for (const { name, label, licence } of packages) {
      counts[licence] = (counts[licence] ?? 0) + 1;
      if (satisfies(licence, isPermitted)) {
        // Offered under a choice of licences that includes one never allowed:
        // say which side is being relied on.
        if (licencesIn(licence).some(isDenied)) chosen.push(`${label} (${licence})`);
        continue;
      }

      // Not one acceptable reading. If every reading involves the GPL or
      // AGPL, no exception can help.
      if (licencesIn(licence).some(isDenied) && !satisfies(licence, (one) => !isDenied(one))) {
        violations.push(
          `${label} (${group}) is licensed ${licence}. GPL and AGPL licences are not allowed, and no exception can allow them: remove or replace the package.`,
        );
        continue;
      }
      const exception = exceptionFor(name, policy.exceptions);
      if (exception === undefined) {
        violations.push(
          `${label} (${group}) is licensed ${licence}, which is not an allowed licence, and there is no exception for the package. Remove it, or record a decision in scripts/licence-policy.mjs.`,
        );
      } else if (exception.licence !== licence) {
        violations.push(
          `${label} (${group}) is licensed ${licence}, but its exception was decided for ${exception.licence}. Review the exception in scripts/licence-policy.mjs.`,
        );
      } else if (exception.scope === 'development' && group === 'production') {
        violations.push(
          `${label} is licensed ${licence} and its exception covers development use only, but it is now reached through "dependencies". Review the exception in scripts/licence-policy.mjs.`,
        );
      } else {
        const used = exceptionsUsed.get(exception) ?? [];
        used.push(`${label} (${group})`);
        exceptionsUsed.set(exception, used);
      }
    }
  }

  // An exception that names a GPL or AGPL licence is itself a mistake.
  for (const exception of policy.exceptions) {
    if (isDenied(exception.licence)) {
      violations.push(
        `The exception for ${exception.package} names ${exception.licence}. GPL and AGPL licences cannot be excepted.`,
      );
    }
  }

  return {
    violations,
    exceptionsUsed,
    chosen,
    unusedExceptions: policy.exceptions.filter((exception) => !exceptionsUsed.has(exception)),
    counts,
    checked: groups.map(([group, packages]) => [group, packages.length]),
  };
}

function listFromPnpm(group) {
  const flag = group === 'production' ? '--prod' : '--dev';
  const output = execFileSync('pnpm', ['licenses', 'list', '--recursive', flag, '--json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(output);
}

function main() {
  const { values } = parseArgs({
    options: { production: { type: 'string' }, development: { type: 'string' } },
  });
  const fromFiles = values.production !== undefined || values.development !== undefined;
  if (fromFiles && (values.production === undefined || values.development === undefined)) {
    throw new Error('Give both --production and --development, or neither.');
  }
  const read = (file) => JSON.parse(readFileSync(path.resolve(file), 'utf8'));
  const listings = fromFiles
    ? { production: read(values.production), development: read(values.development) }
    : { production: listFromPnpm('production'), development: listFromPnpm('development') };

  const result = evaluate(listings);
  const total = result.checked.reduce((sum, [, count]) => sum + count, 0);
  if (total === 0) {
    throw new Error('pnpm listed no dependencies. Run "pnpm install" first.');
  }

  console.log(
    `Checked ${result.checked.map(([group, count]) => `${count} ${group}`).join(' and ')} dependencies ` +
      '(development means reached only through devDependencies).',
  );
  console.log(
    Object.entries(result.counts)
      .sort((a, b) => b[1] - a[1])
      .map(([licence, count]) => `  ${licence}: ${count}`)
      .join('\n'),
  );

  if (result.exceptionsUsed.size > 0) {
    console.log('\nAllowed by a recorded exception (scripts/licence-policy.mjs):');
    for (const [exception, packages] of result.exceptionsUsed) {
      console.log(`  ${packages.join(', ')}: ${exception.licence}. ${exception.confirmation}`);
    }
  }
  if (result.chosen.length > 0) {
    console.log(
      `\nOffered under a choice of licences and used under the allowed one, not the GPL: ${result.chosen.join(', ')}.`,
    );
  }
  for (const exception of result.unusedExceptions) {
    console.log(
      `\nNote: the exception for ${exception.package} matches nothing installed here. Remove it from scripts/licence-policy.mjs if the package is gone for good.`,
    );
  }

  if (result.violations.length > 0) {
    console.error(`\nThe licence check failed:`);
    for (const violation of result.violations) console.error(`  - ${violation}`);
    return 1;
  }
  console.log('\nEvery dependency licence is allowed.');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`The licence check could not run. ${error.message}`);
    process.exitCode = 2;
  }
}
