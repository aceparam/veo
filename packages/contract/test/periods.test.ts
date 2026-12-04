import { describe, expect, it } from 'vitest';

import * as contract from '../src/index.ts';
import {
  ACCOUNT_EVENT_RETENTION_DAYS,
  ENDED_SESSION_RETENTION_DAYS,
  INVITATION_LIFETIME_DAYS,
  INVITATION_RETENTION_DAYS,
  LIMIT_COUNT_RETENTION_HOURS,
  PENDING_CODE_RETENTION_HOURS,
  REMOVED_PROFILE_RETENTION_DAYS,
  SESSION_IDLE_DAYS,
  SESSION_MAX_DAYS,
} from '../src/index.ts';

// The numbers are the ones the specs give (`member-sign-in`: staying signed
// in, what an invitation record holds, what the limits store, short-lived
// sign-in records, a record of account events). They are written out here a
// second time on purpose: a period is changed through the specs and the
// privacy notice, never by editing one line.
describe('the periods the service keeps things for', () => {
  it('ends a session after 90 days without use, or 180 days after it began', () => {
    expect(SESSION_IDLE_DAYS).toBe(90);
    expect(SESSION_MAX_DAYS).toBe(180);
  });

  it('keeps the record of a session for 30 days after it ended', () => {
    expect(ENDED_SESSION_RETENTION_DAYS).toBe(30);
  });

  it('keeps the record of an account event for 90 days', () => {
    expect(ACCOUNT_EVENT_RETENTION_DAYS).toBe(90);
  });

  it('lets an invitation be used for 14 days, and keeps its record 30 days after that', () => {
    expect(INVITATION_LIFETIME_DAYS).toBe(14);
    expect(INVITATION_RETENTION_DAYS).toBe(30);
  });

  it('keeps an unused code and a limit count for 24 hours at the most', () => {
    expect(PENDING_CODE_RETENTION_HOURS).toBe(24);
    expect(LIMIT_COUNT_RETENTION_HOURS).toBe(24);
  });

  it('keeps a profile the operator removed for 180 days', () => {
    expect(REMOVED_PROFILE_RETENTION_DAYS).toBe(180);
  });

  it('gives every period as a whole number, named for its unit', () => {
    const periods = Object.entries(contract).filter(([name]) =>
      /_(MINUTES|HOURS|DAYS)$/.test(name),
    );
    // The nine above, and the three that live beside their schemas.
    expect(periods.map(([name]) => name).sort()).toEqual([
      'ACCOUNT_EVENT_RETENTION_DAYS',
      'CLOSED_ACCOUNT_RETENTION_DAYS',
      'EMAIL_SERVICE_RETENTION_DAYS',
      'ENDED_SESSION_RETENTION_DAYS',
      'INVITATION_LIFETIME_DAYS',
      'INVITATION_RETENTION_DAYS',
      'LIMIT_COUNT_RETENTION_HOURS',
      'PENDING_CODE_RETENTION_HOURS',
      'REMOVED_PROFILE_RETENTION_DAYS',
      'SESSION_IDLE_DAYS',
      'SESSION_MAX_DAYS',
      'SIGN_IN_CODE_LIFETIME_MINUTES',
    ]);
    for (const [name, value] of periods) {
      expect(Number.isInteger(value) && (value as number) > 0, name).toBe(true);
    }
  });
});
