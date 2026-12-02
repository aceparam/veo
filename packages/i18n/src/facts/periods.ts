import {
  ACCOUNT_EVENT_RETENTION_DAYS,
  CLOSED_ACCOUNT_RETENTION_DAYS,
  ENDED_SESSION_RETENTION_DAYS,
  INVITATION_LIFETIME_DAYS,
  INVITATION_RETENTION_DAYS,
  LIMIT_COUNT_RETENTION_HOURS,
  PENDING_CODE_RETENTION_HOURS,
  REMOVED_PROFILE_RETENTION_DAYS,
  SESSION_IDLE_DAYS,
  SESSION_MAX_DAYS,
  SIGN_IN_CODE_LIFETIME_MINUTES,
} from '@app/contract';

import type { FactIdOfKind } from './deployment-facts.ts';
import { deploymentFacts } from './deployment-facts.ts';
import type { NoticeAddition, NotStated, OpenEnded, Period, SettingPeriod } from './types.ts';

/**
 * The periods the service itself enforces, by the name each has in
 * `@app/contract`. The numbers are the contract's own: nothing here writes
 * one. A test fails when the contract gains a period that is not listed.
 *
 * The contract's `EMAIL_SERVICE_RETENTION_DAYS` is deliberately absent: it
 * is the email company's period, not ours, and its source is the fact
 * `emailCompany.messageRetention`. A test holds the two together.
 */
export const contractPeriods = {
  SIGN_IN_CODE_LIFETIME_MINUTES: { amount: SIGN_IN_CODE_LIFETIME_MINUTES, unit: 'minutes' },
  PENDING_CODE_RETENTION_HOURS: { amount: PENDING_CODE_RETENTION_HOURS, unit: 'hours' },
  LIMIT_COUNT_RETENTION_HOURS: { amount: LIMIT_COUNT_RETENTION_HOURS, unit: 'hours' },
  SESSION_IDLE_DAYS: { amount: SESSION_IDLE_DAYS, unit: 'days' },
  SESSION_MAX_DAYS: { amount: SESSION_MAX_DAYS, unit: 'days' },
  ENDED_SESSION_RETENTION_DAYS: { amount: ENDED_SESSION_RETENTION_DAYS, unit: 'days' },
  ACCOUNT_EVENT_RETENTION_DAYS: { amount: ACCOUNT_EVENT_RETENTION_DAYS, unit: 'days' },
  INVITATION_LIFETIME_DAYS: { amount: INVITATION_LIFETIME_DAYS, unit: 'days' },
  INVITATION_RETENTION_DAYS: { amount: INVITATION_RETENTION_DAYS, unit: 'days' },
  CLOSED_ACCOUNT_RETENTION_DAYS: { amount: CLOSED_ACCOUNT_RETENTION_DAYS, unit: 'days' },
  REMOVED_PROFILE_RETENTION_DAYS: { amount: REMOVED_PROFILE_RETENTION_DAYS, unit: 'days' },
} as const satisfies Record<string, Period>;

/** The name of a period the service enforces. */
export type ContractPeriodName = keyof typeof contractPeriods;

/**
 * The periods that no version of the notice states until a version adds
 * what they belong to (see `noticeAdditions`). The notice states every
 * other period, and its fingerprint covers them all; one of these joins
 * the fingerprint with the version that adds it.
 */
export const laterContractPeriods = {
  REMOVED_PROFILE_RETENTION_DAYS: 'profiles',
} as const satisfies Partial<Record<ContractPeriodName, NoticeAddition>>;

/**
 * Which length of time is meant, by reference: a constant of the contract,
 * or a deployment fact. The inventory never holds a number of its own.
 */
export type PeriodRef =
  | { readonly from: 'contract'; readonly constant: ContractPeriodName }
  | { readonly from: 'fact'; readonly fact: FactIdOfKind<'period'> };

/**
 * The length of time a reference stands for: a number with its unit, a
 * build setting that supplies the number, something kept with no fixed
 * length, a length the company keeping it does not state, or `null` when
 * the fact is not known yet.
 */
export function resolvePeriod(
  ref: PeriodRef,
): Period | SettingPeriod | OpenEnded | NotStated | null {
  return ref.from === 'contract' ? contractPeriods[ref.constant] : deploymentFacts[ref.fact].value;
}

/**
 * A period whose number is a build setting, with the number read from the
 * settings given, such as the environment of the build that renders the
 * pages. `null` when the setting is missing or is not a whole number above
 * zero; whoever renders the notice decides what a build without it does.
 */
export function settingPeriod(
  period: SettingPeriod,
  settings: Readonly<Record<string, string | undefined>>,
): Period | null {
  const text = settings[period.setting]?.trim() ?? '';
  if (!/^[1-9][0-9]*$/.test(text)) return null;
  return { amount: Number(text), unit: period.unit };
}
