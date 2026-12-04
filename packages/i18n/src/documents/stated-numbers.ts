/**
 * The numbers the terms and the privacy notice state that are neither a
 * period the service enforces (those are constants of `@app/contract`) nor
 * a fact about the deployment (those are in `../facts`): they are promises
 * the documents themselves make, decided in the design of
 * `add-terms-and-privacy-notice` and held by its spec.
 *
 * Both documents take them from here, so the two cannot disagree, and no
 * entry of either document writes one. Changing one changes what people are
 * promised: it goes through a change to the spec, and both versions are
 * raised with it (the fingerprints see to that).
 */
export const statedNumbers = {
  /** The age a person declares at sign-up: the service is for people of this age or over. */
  minimumAge: 18,
  /** Members are told at least this many days before a new version of a document takes effect (decision 8). */
  changeNoticeDays: 14,
  /** Members are told at least this many days before a company takes over the service (decision 10). */
  handoverNoticeDays: 30,
  /** Members are told this many days before the pilot ends, where that is possible (decision 10). */
  pilotEndNoticeDays: 30,
  /**
   * A member whose membership is ended for no breach is told this many days
   * ahead (the legal review of the drafted text, decided on 2026-11-30).
   */
  membershipEndNoticeDays: 14,
  /**
   * Within this many days we do what a person asks about their details, or
   * tell them why we cannot (the compliance review of the drafted text,
   * decided on 2026-11-30).
   */
  requestAnswerDays: 30,
  /**
   * Within this many days the person responsible, as grievance officer,
   * decides a complaint about a profile (decision 12 of
   * `add-member-profiles`; the legal and compliance reviews of 2026-12-02).
   * Stated only by the terms that describe profiles: no version in the list
   * of versions does yet, so no rendered document states it today.
   */
  grievanceDecisionDays: 7,
  /**
   * Within this many hours the person responsible, as grievance officer,
   * acknowledges a complaint about a profile (the compliance review of task
   * 4.2 of `add-member-profiles`, 2026-12-02). Stated, like the days above,
   * only by the terms that describe profiles.
   */
  grievanceAcknowledgeHours: 24,
} as const;

/** The name of one of those numbers, which is also the placeholder an entry uses for it. */
export type StatedNumberName = keyof typeof statedNumbers;
