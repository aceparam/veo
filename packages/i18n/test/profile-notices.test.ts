import { describe, expect, it } from 'vitest';

import { documentEntries } from '../src/documents/pending/profiles.ts';
import { noticesEn } from '../src/notices/en.ts';

// Task 2.6 of add-member-profiles, as the review of task 4.2 settled it: the
// reasons the operator's profile commands give are exactly the rules of the
// terms' "Profiles" section, worded as the terms word them, and an order.
// The terms that describe profiles are still pending text, so this holds the
// emails to that text; publishing it moves the text, not this rule.

const rules = Object.keys(noticesEn).filter((key) => key.startsWith('notice.profile.rule.'));
// The items of the list "On a profile, do not:". `notChecked` is the
// sentence that says we do not check profiles, not a rule.
const forbidden = Object.keys(documentEntries).filter(
  (key) => /^site\.terms\.profiles\.not[A-Z]/.test(key) && key !== 'site.terms.profiles.notChecked',
);
const entry = (key: string) => (documentEntries as Readonly<Record<string, string>>)[key] ?? '';

describe('the reasons a profile is hidden or removed for', () => {
  it('are one for each rule of the terms, and no more', () => {
    // "Write only about yourself", and one for each "do not".
    expect(rules).toHaveLength(forbidden.length + 1);
  });

  it('word the rule to write only about yourself as the terms do', () => {
    const rule = noticesEn['notice.profile.rule.aboutSomeoneElse'];
    const sentence = rule.charAt(0).toUpperCase() + rule.slice(1);
    expect(entry('site.terms.profiles.what')).toContain(`${sentence}.`);
  });

  it('word each "do not" as the terms do', () => {
    expect(entry('site.terms.profiles.lead')).toBe('On a profile, do not:');
    const worded = rules
      .filter((key) => key !== 'notice.profile.rule.aboutSomeoneElse')
      .map((key) => noticesEn[key as keyof typeof noticesEn])
      .sort();
    expect(worded).toEqual(forbidden.map((key) => `do not ${entry(key)}`).sort());
  });
});
