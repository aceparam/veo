// Tests for the dependency licence check (task 7.2), run by `pnpm test`.
// The fixtures are made-up listings in the shape `pnpm licenses list --json`
// prints; no real package is involved.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';

import { evaluate, satisfies } from './licence-check.mjs';
import * as policy from './licence-policy.mjs';

const script = path.join(import.meta.dirname, 'licence-check.mjs');
const fixture = (name) => path.join(import.meta.dirname, 'fixtures', 'licences', `${name}.json`);

/** Runs the check, as CI does, over two fixture listings. */
function check(production, development) {
  const result = spawnSync(
    process.execPath,
    [script, '--production', fixture(production), '--development', fixture(development)],
    { encoding: 'utf8' },
  );
  return { status: result.status, output: result.stdout + result.stderr };
}

const listing = (name, licence, version = '1.0.0') => ({
  [licence]: [{ name, versions: [version], license: licence }],
});
const testPolicy = (exceptions) => ({ ...policy, exceptions });

describe('the licence check command', () => {
  it('passes when every dependency has a permissive licence', () => {
    const { status, output } = check('permissive', 'empty');
    assert.equal(status, 0, output);
    assert.match(output, /Every dependency licence is allowed/);
  });

  it('fails on a GPL dependency and names the package and its licence', () => {
    const { status, output } = check('gpl', 'empty');
    assert.equal(status, 1, output);
    assert.match(output, /example-gpl-library@3\.2\.1 \(production\) is licensed GPL-3\.0-only/);
    assert.doesNotMatch(output, /Every dependency licence is allowed/);
  });

  it('fails on a GPL or AGPL dependency that is only used in development', () => {
    for (const development of ['gpl', 'agpl']) {
      const { status, output } = check('permissive', development);
      assert.equal(status, 1, output);
      assert.match(output, /\(development\) is licensed A?GPL-3\.0/);
    }
  });

  it('says so, with its own exit status, when it cannot run', () => {
    const { status, output } = check('permissive', 'no-such-file');
    assert.equal(status, 2, output);
    assert.match(output, /could not run/);
  });
});

describe('judging a listing', () => {
  const none = {};

  it('allows the licences counsel named and the recorded equivalents', () => {
    for (const licence of [...policy.allowedLicences, ...Object.keys(policy.equivalentLicences)]) {
      const result = evaluate({ production: listing('some-library', licence), development: none });
      assert.deepEqual(result.violations, [], licence);
    }
  });

  it('refuses a licence nobody has decided about', () => {
    for (const licence of ['LGPL-3.0-or-later', 'MPL-2.0', 'SSPL-1.0', 'Unknown', 'UNLICENSED']) {
      const result = evaluate({ production: listing('some-library', licence), development: none });
      assert.equal(result.violations.length, 1, licence);
      assert.match(result.violations[0], /some-library@1\.0\.0/);
    }
  });

  it('uses the permissive side of a choice of licences, and reports that it did', () => {
    const result = evaluate({
      production: listing('some-library', '(BSD-3-Clause OR GPL-2.0)'),
      development: none,
    });
    assert.deepEqual(result.violations, []);
    assert.deepEqual(result.chosen, ['some-library@1.0.0 ((BSD-3-Clause OR GPL-2.0))']);
  });

  it('refuses a choice with no allowed side, and a combination that includes the GPL', () => {
    for (const licence of ['(GPL-2.0-only OR GPL-3.0-only)', '(MIT AND GPL-3.0-or-later)']) {
      const result = evaluate({ production: listing('some-library', licence), development: none });
      assert.equal(result.violations.length, 1, licence);
      assert.match(result.violations[0], /GPL and AGPL licences are not allowed/);
    }
  });

  it('allows a package with an exception, for the licence the exception names only', () => {
    const exception = {
      package: 'some-tool',
      licence: 'MPL-2.0',
      scope: 'development',
      reason: 'A test.',
      confirmation: 'Pending.',
    };
    const allowed = evaluate(
      { production: none, development: listing('some-tool', 'MPL-2.0') },
      testPolicy([exception]),
    );
    assert.deepEqual(allowed.violations, []);
    assert.deepEqual([...allowed.exceptionsUsed.keys()], [exception]);

    const relicensed = evaluate(
      { production: none, development: listing('some-tool', 'EUPL-1.2') },
      testPolicy([exception]),
    );
    assert.match(relicensed.violations[0], /its exception was decided for MPL-2\.0/);
  });

  it('refuses a development-only exception once the package is a production dependency', () => {
    const exception = {
      package: 'some-tool',
      licence: 'MPL-2.0',
      scope: 'development',
      reason: 'A test.',
      confirmation: 'Pending.',
    };
    const result = evaluate(
      { production: listing('some-tool', 'MPL-2.0'), development: listing('some-tool', 'MPL-2.0') },
      testPolicy([exception]),
    );
    assert.equal(result.violations.length, 1);
    assert.match(result.violations[0], /covers development use only/);
  });

  it('never lets an exception allow the GPL or AGPL', () => {
    const exception = {
      package: 'some-tool',
      licence: 'AGPL-3.0-only',
      scope: 'any',
      reason: 'A test.',
      confirmation: 'Pending.',
    };
    const result = evaluate(
      { production: listing('some-tool', 'AGPL-3.0-only'), development: none },
      testPolicy([exception]),
    );
    assert.equal(result.violations.length, 2);
    assert.match(result.violations[0], /no exception can allow them/);
    assert.match(result.violations[1], /cannot be excepted/);
  });

  it('judges each version of a package by its own licence', () => {
    const result = evaluate({
      production: listing('some-library', 'MIT', '1.0.0'),
      development: listing('some-library', 'GPL-3.0-only', '2.0.0'),
    });
    assert.equal(result.violations.length, 1);
    assert.match(result.violations[0], /some-library@2\.0\.0 \(development\)/);
  });
});

describe('reading licence expressions', () => {
  const permissive = (licence) => licence === 'MIT' || licence === 'ISC';

  it('reads OR, AND, brackets and WITH', () => {
    assert.equal(satisfies('MIT', permissive), true);
    assert.equal(satisfies('(MIT OR GPL-3.0-only)', permissive), true);
    assert.equal(satisfies('MIT AND ISC', permissive), true);
    assert.equal(satisfies('MIT AND GPL-3.0-only', permissive), false);
    assert.equal(satisfies('GPL-3.0-only OR (MIT AND ISC)', permissive), true);
    assert.equal(satisfies('GPL-2.0-only WITH Classpath-exception-2.0', permissive), false);
  });

  it('treats what it cannot read as not allowed', () => {
    for (const expression of ['', '(MIT', 'MIT OR', 'SEE LICENSE IN LICENSE.txt', 'MIT ISC']) {
      assert.equal(satisfies(expression, permissive), false, expression);
    }
  });
});

describe('the recorded policy', () => {
  it('allows no GPL or AGPL licence anywhere', () => {
    const everything = [
      ...policy.allowedLicences,
      ...Object.keys(policy.equivalentLicences),
      ...policy.exceptions.map((exception) => exception.licence),
    ];
    for (const licence of everything) assert.doesNotMatch(licence, policy.deniedLicences);
    for (const licence of ['GPL-2.0', 'GPL-3.0-only', 'AGPL-3.0-or-later', 'gpl-3.0']) {
      assert.match(licence, policy.deniedLicences);
    }
    assert.doesNotMatch('LGPL-3.0-or-later', policy.deniedLicences);
  });

  it('gives every exception a package, a licence, a scope, a reason and a note that a lawyer must confirm it', () => {
    for (const exception of policy.exceptions) {
      assert.ok(exception.package.length > 0);
      assert.ok(exception.licence.length > 0);
      assert.ok(['development', 'any'].includes(exception.scope), exception.package);
      assert.ok(exception.reason.length > 40, exception.package);
      assert.match(exception.confirmation, /pending confirmation by a qualified lawyer/i);
    }
  });
});
