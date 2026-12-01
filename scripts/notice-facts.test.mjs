// Tests that hold the privacy notice's facts (packages/i18n/src/facts) to the
// rest of the repository: task 2.2 of add-terms-and-privacy-notice. A setting
// that restates a fact must equal it, a source that names a file must name
// one that exists, and a fact that is "to confirm" must name a real task.
// They read text only, need no container and run with `pnpm test`.
//
// The facts' own rules are tested in packages/i18n/test/facts.test.ts, and
// what the database holds against the inventory in the API's tests.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { parseEnv } from 'node:util';

import {
  apiVariables,
  imageBuildArguments,
  memberBuildVariables,
  readSettings,
  SETTING_NAMES,
} from '../deploy/tools/settings.mjs';
import {
  deploymentFacts,
  emailSendersWithoutCompany,
  factsToConfirm,
  settingPeriod,
} from '../packages/i18n/src/facts/index.ts';

const root = path.join(import.meta.dirname, '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

/**
 * The age in days of the oldest line the server's journal can hold, from the
 * text of the start-up script. The journal deletes whole files: a file goes
 * once its first line is older than the limit, and a file is one day long,
 * so the oldest line is the limit and one file old.
 */
function oldestJournalLineDays(startUp) {
  const settings =
    /^cat > \/etc\/systemd\/journald\.conf\.d\/pilot\.conf <<'SETTINGS'\n([\s\S]*?)\nSETTINGS$/m.exec(
      startUp,
    )?.[1];
  assert.ok(settings, 'the start-up script no longer writes the journal settings as it did');
  const limits = settings.match(/^MaxRetentionSec=.*$/gm) ?? [];
  const files = settings.match(/^MaxFileSec=.*$/gm) ?? [];
  assert.equal(limits.length, 1, 'the journal has one limit on the age of a line');
  assert.equal(files.length, 1, 'the journal has one length of a file');
  const limit = /^MaxRetentionSec=([1-9][0-9]*)day$/.exec(limits[0]);
  const file = /^MaxFileSec=([1-9][0-9]*)day$/.exec(files[0]);
  assert.ok(limit && file, 'the journal settings are given in whole days');
  return Number(limit[1]) + Number(file[1]);
}

describe('the log period the notice states', () => {
  const fact = deploymentFacts['logs.retention'];

  it("is the journal's own limit in the server's start-up script", () => {
    assert.equal(fact.value.unit, 'days');
    assert.equal(oldestJournalLineDays(read('deploy/server/start-up.sh')), fact.value.amount);
    assert.deepEqual(fact.source.files, ['deploy/server/start-up.sh']);
  });

  it('is not the limit of a script that keeps lines for another length of time', () => {
    const changed = (from, to) => {
      const startUp = read('deploy/server/start-up.sh');
      assert.ok(startUp.includes(from));
      return startUp.replace(from, to);
    };
    const shorter = changed('MaxRetentionSec=179day', 'MaxRetentionSec=29day');
    assert.equal(oldestJournalLineDays(shorter), 30);
    assert.notEqual(oldestJournalLineDays(shorter), fact.value.amount);
    // A longer file makes the oldest line older, whatever the limit says.
    const longerFiles = changed('MaxFileSec=1day', 'MaxFileSec=7day');
    assert.notEqual(oldestJournalLineDays(longerFiles), fact.value.amount);
    // A limit that is gone, or said twice, is not read as a number at all.
    assert.throws(() => oldestJournalLineDays(changed('MaxRetentionSec=179day\n', '')));
    assert.throws(() =>
      oldestJournalLineDays(
        changed('MaxRetentionSec=179day', 'MaxRetentionSec=179day\nMaxRetentionSec=1year'),
      ),
    );
    assert.throws(() =>
      oldestJournalLineDays(changed('MaxRetentionSec=179day', 'MaxRetentionSec=6month')),
    );
  });
});

describe('the reply time the notice states', () => {
  const fact = deploymentFacts['contact.replyTime'];
  const example = parseEnv(read('deploy/settings.example.env'));
  const settings = readSettings(example);

  it('is the setting every build is given, and holds no number of its own', () => {
    const { setting, unit } = fact.value;
    assert.deepEqual(Object.keys(fact.value).sort(), ['setting', 'unit']);
    assert.ok(SETTING_NAMES.includes(setting), `${setting} is not a setting of the deployment`);
    assert.ok(fact.source.files.includes('deploy/tools/settings.mjs'));
    assert.ok(fact.source.files.includes('deploy/settings.example.env'));
    // The settings tool calls them working days, as the wording does.
    assert.equal(unit, 'workingDays');
    assert.throws(() => readSettings({ ...example, [setting]: '0' }), /working days from 1 to 99/);
  });

  it('comes out as the number the member app, the API and the image are given', () => {
    const period = settingPeriod(fact.value, example);
    assert.deepEqual(period, { amount: settings.contactReplyDays, unit: 'workingDays' });
    const { setting } = fact.value;
    assert.equal(apiVariables(settings)[setting], String(period.amount));
    assert.equal(imageBuildArguments(settings)[setting], String(period.amount));
    assert.equal(
      memberBuildVariables(settings).EXPO_PUBLIC_CONTACT_REPLY_DAYS,
      String(period.amount),
    );
  });

  it('comes out as nothing when the fact names a setting the deployment does not have', () => {
    const misnamed = { ...fact.value, setting: 'CONTACT_REPLY_TIME' };
    assert.equal(SETTING_NAMES.includes(misnamed.setting), false);
    assert.equal(settingPeriod(misnamed, example), null);
  });
});

describe('the email sender a deployment is given', () => {
  it('is one whose company the facts name', () => {
    const settings = readSettings(parseEnv(read('deploy/settings.example.env')));
    const sender = apiVariables(settings).EMAIL_SENDER;
    assert.deepEqual(emailSendersWithoutCompany([sender]), []);
    assert.deepEqual(emailSendersWithoutCompany(['another-service']), ['another-service']);
  });
});

describe('a fact read in the repository', () => {
  const files = (facts) =>
    Object.entries(facts).flatMap(([name, fact]) =>
      fact.source.read === 'repository' ? fact.source.files.map((file) => [name, file]) : [],
    );
  const missing = (facts) =>
    files(facts)
      .filter(
        ([, file]) =>
          path.isAbsolute(file) || file.includes('..') || !existsSync(path.join(root, file)),
      )
      .map(([name, file]) => `${name}: ${file}`);

  it('names files that exist', () => {
    assert.ok(files(deploymentFacts).length > 10);
    assert.deepEqual(missing(deploymentFacts), []);
  });

  it('is caught when it names a file that does not', () => {
    const broken = {
      'logs.retention': {
        ...deploymentFacts['logs.retention'],
        source: { read: 'repository', tag: 'config', files: ['deploy/server/start-down.sh'] },
      },
      'host.name': {
        ...deploymentFacts['host.name'],
        source: { read: 'repository', tag: 'config', files: ['../outside.md'] },
      },
    };
    assert.deepEqual(missing(broken), [
      'logs.retention: deploy/server/start-down.sh',
      'host.name: ../outside.md',
    ]);
  });
});

describe('a fact that is still to confirm', () => {
  /** The tasks of a change, by number: whether each is the founder's and whether it is done. */
  function tasksOf(change) {
    const changes = path.join(root, 'openspec', 'changes');
    const archived = existsSync(path.join(changes, 'archive'))
      ? readdirSync(path.join(changes, 'archive'))
          .filter((name) => name.endsWith(`-${change}`))
          .map((name) => path.join(changes, 'archive', name))
      : [];
    const folder = [path.join(changes, change), ...archived].find((each) =>
      existsSync(path.join(each, 'tasks.md')),
    );
    assert.ok(folder, `the change ${change} has no tasks.md, open or archived`);
    const tasks = new Map();
    for (const line of readFileSync(path.join(folder, 'tasks.md'), 'utf8').split('\n')) {
      const task = /^- \[([ x])\] (\d+\.\d+) (Founder: )?/.exec(line);
      if (task) tasks.set(task[2], { done: task[1] === 'x', founder: task[3] !== undefined });
    }
    return tasks;
  }

  /** What is wrong with the tasks the unconfirmed facts name. */
  function taskProblems(unconfirmed) {
    const problems = [];
    for (const { fact, toConfirm } of unconfirmed) {
      const tasks = tasksOf(toConfirm.change);
      for (const number of toConfirm.tasks) {
        const task = tasks.get(number);
        if (!task) problems.push(`${fact}: ${toConfirm.change} has no task ${number}`);
        else if (toConfirm.by === 'founder' && !task.founder)
          problems.push(`${fact}: task ${number} of ${toConfirm.change} is not the founder's`);
      }
    }
    return problems;
  }

  it("names tasks that exist, and the founder only for tasks that are the founder's", () => {
    const unconfirmed = factsToConfirm();
    assert.ok(unconfirmed.length > 0);
    assert.deepEqual(taskProblems(unconfirmed), []);
  });

  it("is caught when it names a task that does not exist, or one that is not the founder's", () => {
    const founder = (tasks) => ({
      fact: 'backups.region',
      toConfirm: { change: 'deploy-invite-only-pilot', tasks, by: 'founder', what: 'Where.' },
    });
    assert.deepEqual(taskProblems([founder(['1.7'])]), []);
    assert.deepEqual(taskProblems([founder(['1.70'])]), [
      'backups.region: deploy-invite-only-pilot has no task 1.70',
    ]);
    // 2.1 was the developer's: the real sender.
    assert.deepEqual(taskProblems([founder(['2.1'])]), [
      "backups.region: task 2.1 of deploy-invite-only-pilot is not the founder's",
    ]);
  });
});
