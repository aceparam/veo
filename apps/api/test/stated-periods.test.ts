import type { ContractPeriodName } from '@app/i18n/facts';
import { contractPeriods, inventory, resolvePeriod } from '@app/i18n/facts';
import { describe, expect, it } from 'vitest';

import { ACCOUNT_EVENT_RETENTION_MS } from '../src/modules/account-events/index.ts';
import { CLOSED_ACCOUNT_RETENTION_MS } from '../src/modules/accounts/index.ts';
import {
  INVITATION_LIFETIME_MS,
  INVITATION_RETENTION_MS,
} from '../src/modules/invitations/index.ts';
import { REMOVED_PROFILE_RETENTION_MS } from '../src/modules/profiles/index.ts';
import { LIMIT_RETENTION_MS } from '../src/modules/rate-limits/index.ts';
import {
  SESSION_ABSOLUTE_MS,
  SESSION_IDLE_MS,
  SESSION_RETENTION_MS,
} from '../src/modules/sessions/index.ts';
import { CODE_LIFETIME_MS, CODE_RETENTION_MS } from '../src/modules/sign-in/index.ts';

// The periods the privacy notice states are the periods the service works
// by: tasks 2.1 and 2.2 of add-terms-and-privacy-notice. The notice takes
// each from `@app/contract`, through the inventory in `@app/i18n/facts`;
// this holds what each module expires and purges by to the same number.
// What each module then does with its number, to the millisecond, is tested
// beside it (sessions, invitations, retention and the others).

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const milliseconds = { minutes: MINUTE, hours: HOUR, days: DAY } as const;

/** What the service really works by, for each period the contract names. */
const enforced: Record<ContractPeriodName, number> = {
  SIGN_IN_CODE_LIFETIME_MINUTES: CODE_LIFETIME_MS,
  PENDING_CODE_RETENTION_HOURS: CODE_RETENTION_MS,
  LIMIT_COUNT_RETENTION_HOURS: LIMIT_RETENTION_MS,
  SESSION_IDLE_DAYS: SESSION_IDLE_MS,
  SESSION_MAX_DAYS: SESSION_ABSOLUTE_MS,
  ENDED_SESSION_RETENTION_DAYS: SESSION_RETENTION_MS,
  ACCOUNT_EVENT_RETENTION_DAYS: ACCOUNT_EVENT_RETENTION_MS,
  INVITATION_LIFETIME_DAYS: INVITATION_LIFETIME_MS,
  INVITATION_RETENTION_DAYS: INVITATION_RETENTION_MS,
  CLOSED_ACCOUNT_RETENTION_DAYS: CLOSED_ACCOUNT_RETENTION_MS,
  // Written now; the operator's removal and its purge use it (task 2.6 of add-member-profiles).
  REMOVED_PROFILE_RETENTION_DAYS: REMOVED_PROFILE_RETENTION_MS,
};

describe('a period the privacy notice states', () => {
  it.each(Object.keys(contractPeriods) as ContractPeriodName[])(
    'is the one the service works by: %s',
    (name) => {
      const period = contractPeriods[name];
      expect(enforced[name]).toBe(period.amount * milliseconds[period.unit]);
    },
  );

  it('is 180 days for the closed-account record, 90 and 180 for a session, and a day for a code and a count', () => {
    expect(CLOSED_ACCOUNT_RETENTION_MS).toBe(180 * DAY);
    expect(SESSION_IDLE_MS).toBe(90 * DAY);
    expect(SESSION_ABSOLUTE_MS).toBe(180 * DAY);
    expect(SESSION_RETENTION_MS).toBe(30 * DAY);
    expect(ACCOUNT_EVENT_RETENTION_MS).toBe(90 * DAY);
    expect(INVITATION_LIFETIME_MS).toBe(14 * DAY);
    expect(INVITATION_RETENTION_MS).toBe(30 * DAY);
    expect(CODE_RETENTION_MS).toBe(24 * HOUR);
    expect(LIMIT_RETENTION_MS).toBe(24 * HOUR);
    expect(CODE_LIFETIME_MS).toBe(10 * MINUTE);
  });

  it('is, for everything kept in the database, one the service enforces itself', () => {
    for (const [name, item] of Object.entries(inventory)) {
      if (item.where !== 'database') continue;
      for (const [slot, ref] of Object.entries(item.periods)) {
        expect(ref.from, `${name}.${slot}`).toBe('contract');
        const period = resolvePeriod(ref);
        expect(period !== null && 'amount' in period, `${name}.${slot}`).toBe(true);
      }
    }
  });
});
