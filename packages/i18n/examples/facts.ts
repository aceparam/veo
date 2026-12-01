// examples/facts.ts
// The privacy notice's facts are data. A period is looked up, never written
// a second time, and a fact that nobody has confirmed yet says who must.
import { deploymentFacts, factsToConfirm, inventory, resolvePeriod } from '@app/i18n/facts';

/** `{ amount: 90, unit: 'days' }`, from the contract's `SESSION_IDLE_DAYS`. */
export const idleLimit = resolvePeriod(inventory.sessions.periods.idleDays);

/** The page it was read on and the day, for the email company's 30 days. */
export const { source, checked } = deploymentFacts['emailCompany.messageRetention'];

/**
 * What stands between the notice and publication: one line for each fact
 * that is still to confirm, such as
 * "backups.region: founder, task 1.7 of deploy-invite-only-pilot".
 */
export const stillToConfirm = factsToConfirm().map(
  ({ fact, toConfirm }) =>
    `${fact}: ${toConfirm.by}, task ${toConfirm.tasks.join(' and ')} of ${toConfirm.change}`,
);
