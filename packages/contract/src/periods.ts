/**
 * How long the service keeps each kind of record, and how long a session and
 * an invitation last. The API enforces these numbers and the privacy notice
 * states them, so both take them from here: the API as the periods it purges
 * and expires by, the notice through the inventory in `@app/i18n/facts`.
 *
 * Three more periods of the same kind live beside the schemas they belong
 * to: `SIGN_IN_CODE_LIFETIME_MINUTES` (`sign-in.ts`), and
 * `CLOSED_ACCOUNT_RETENTION_DAYS` and `EMAIL_SERVICE_RETENTION_DAYS`
 * (`account.ts`).
 *
 * Changing one changes what the service does with people's data and what
 * the privacy notice says: it goes through a change to the specs, and the
 * notice's version is raised with it.
 */

/** A session ends when it has not been used for this many days. */
export const SESSION_IDLE_DAYS = 90;

/** A session ends this many days after it began, however recently it was used. */
export const SESSION_MAX_DAYS = 180;

/** For how many days the record of a session is kept after it ended or expired. */
export const ENDED_SESSION_RETENTION_DAYS = 30;

/** For how many days the record of an account event is kept. */
export const ACCOUNT_EVENT_RETENTION_DAYS = 90;

/** For how many days an invitation can be used after it was created. */
export const INVITATION_LIFETIME_DAYS = 14;

/** For how many days an invitation's record is kept after it was used or expired. */
export const INVITATION_RETENTION_DAYS = 30;

/**
 * For how many hours, at most, a code that was never used stays stored, with
 * the address it was sent to. It means "gone within this many hours", which
 * is what people are told: the API's purge deletes such a code well before
 * that, so that none is ever stored this long.
 */
export const PENDING_CODE_RETENTION_HOURS = 24;

/**
 * For how many hours, at most, a count kept to limit requests stays stored.
 * Like the period above it means "gone within this many hours", and the
 * purge deletes a count well before that.
 */
export const LIMIT_COUNT_RETENTION_HOURS = 24;

/**
 * For how many days a profile the operator removed for breaking the terms is
 * kept, readable by the operator alone, before it is deleted (decision 2 of
 * `add-member-profiles`). A profile the member deletes is deleted at once.
 * The privacy notice states this number only from the version that
 * describes profiles.
 */
export const REMOVED_PROFILE_RETENTION_DAYS = 180;
