import type { NoticeAddition } from '../facts/types.ts';
import type { DocumentMessageKey } from './catalogues.ts';
import { isDraftVersion } from '../draft-version.ts';
import { statedNumbers } from './stated-numbers.ts';

/**
 * The version of each thing a person is shown and agrees to at sign-up, held
 * with the text it stands for (design decision 4 of
 * `add-terms-and-privacy-notice`).
 *
 * Three things have a version:
 *
 * - `terms`: the terms, and the box "I accept the terms".
 * - `privacyNotice`: the privacy notice, the short notice on the sign-up
 *   screen and the sentence a person agrees to about their email address.
 *   They share one version, because the record of an agreement should say
 *   which words the person was shown.
 * - `ageDeclaration`: the words of the declaration of age, raised only when
 *   those words change.
 *
 * The service is told these versions in its settings
 * (`documentVersionSettings` names them), serves them to the app, and
 * records them with each agreement. A deployment's settings take them from
 * this file, in the same build that renders the pages
 * (deploy/tools/settings.mjs), so nobody types them; a value typed all the
 * same must be the one here, or the build stops. This file imports nothing
 * but the numbers the documents promise and the one-line test of a draft
 * (`../draft-version.ts`), so a tool can read it wherever it is.
 *
 * WHEN THE TEXT CHANGES, THE VERSION IS RAISED. Each entry below carries a
 * fingerprint of everything its text is made of: the entries of the message
 * catalogue, the periods and the facts it states, and the text as rendered.
 * It does not cover the product's name, the name and city of the person
 * responsible, the contact address or the reply time, which are settings of
 * a build; when one of those changes, raise both documents' versions by
 * hand. `test/document-versions.test.ts` works the fingerprint out again
 * and fails when it differs. To change a text:
 *
 * 1. Change it. The test fails and says to raise the version.
 * 2. Add an entry at the END of that document's list below, with a new
 *    version, what changed (an entry of the message catalogue, which the
 *    page shows), and `fingerprint: ''`.
 * 3. Run the test again. It fails once more and gives the fingerprint of the
 *    new version. Read the text it stands for, then store it.
 *
 * A fingerprint is never given for a version that already has one, and no
 * command writes one into this file: storing one is always a decision.
 *
 * A DRAFT is a version whose label begins with `draft`. It has no date on
 * which it took effect, because it never does, and no page presents it as
 * in force. When the founder approves a text, its entry is given a
 * date-based label such as `2026-12-05` and the date it takes effect, and
 * the draft entries before it are removed: a draft was never published. An
 * entry of an approved version is never changed or removed.
 *
 * The order when a text is approved, because the label is part of what is
 * fingerprinted: give the entry its dated label, store the fingerprint the
 * test then gives, have the founder read that build, and only then record
 * the approval, naming that version and that fingerprint.
 *
 * THE DATE IN A LABEL IS THE DAY THE VERSION IS PUBLISHED, and members are
 * told of a change that day. So a version of the kind `change` takes effect
 * at least `changeNoticeDays` after the date it is named for; the check
 * below refuses one that would not. The first version, a correction of
 * spelling or layout and a change that had to come sooner are not held to
 * that. Until the day it takes effect, a page shows the new text and says
 * when it takes effect and which version applies until then
 * (`RenderedVersion` in `rendering.ts`).
 */

/** A calendar date, such as `2026-12-05`. */
export type DocumentDate = `${number}-${number}-${number}`;

/** What has a version. */
export const versionedDocuments = ['terms', 'privacyNotice', 'ageDeclaration'] as const;
export type VersionedDocument = (typeof versionedDocuments)[number];

/** The two that are pages a person reads. */
export const documentIds = ['terms', 'privacyNotice'] as const;
export type DocumentId = (typeof documentIds)[number];

/**
 * What kind of change a version is: the first one; an ordinary change,
 * which members are told of before it takes effect; one that had to take
 * effect sooner; or a correction of spelling or layout, of which nobody is
 * told.
 */
export type ChangeKind = 'first' | 'change' | 'urgentChange' | 'correction';

/** One version, and what changed in it. */
export interface DocumentVersion {
  /** `draft-` and a number, or the date the version is named for, such as `2026-12-05`. */
  readonly version: string;
  /** The day it took effect. `null` for a draft, and only for a draft. */
  readonly effectiveDate: DocumentDate | null;
  /** The fingerprint of its text; `''` only while the version is being raised. */
  readonly fingerprint: string;
  readonly kind: ChangeKind;
  /**
   * What changed, as an entry of the message catalogue, for the list the
   * page shows. `null` for the age declaration, which no page lists.
   */
  readonly whatChanged: DocumentMessageKey | null;
  /** Whether the words a person agrees to at sign-up changed. */
  readonly agreedWordingChanged: boolean;
  /**
   * Whether members had to agree again in the app before the change reached
   * them: `true` for everyone; `'profiles'` for the members who have a
   * profile, who agree again to the profile agreement before their next
   * save (decision 5 of `add-member-profiles`).
   */
  readonly freshAgreementNeeded: boolean | 'profiles';
  /**
   * What this version adds that no earlier version described (see
   * `noticeAdditions` in `@app/i18n/facts`). It and every later version
   * cover it. Left out when it adds nothing of that kind.
   */
  readonly adds?: readonly NoticeAddition[];
}

/** Every version of each, oldest first. The last one is the current one. */
export type DocumentHistory = Readonly<
  Record<VersionedDocument, readonly [DocumentVersion, ...DocumentVersion[]]>
>;

export const documentHistory = {
  // `draft-2` is the text as it was rewritten after the reviews of the
  // first draft (2026-11-30). Its predecessor's fingerprint stands for words
  // that are no longer written anywhere but in the history of this file.
  terms: [
    {
      version: 'draft-1',
      effectiveDate: null,
      fingerprint: '414c213fab0a3ddcf934362755b3e428a678415f445bcacb8b341683d9cc30f5',
      kind: 'first',
      whatChanged: 'site.terms.changeLog.first',
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
    },
    {
      version: 'draft-2',
      effectiveDate: null,
      fingerprint: '94fc4b0117b197b32ea9aea00c43a74f9640fb0ca068f3ed79864f2be6b69373',
      kind: 'change',
      whatChanged: 'site.terms.changeLog.afterReview',
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
    },
    // After the second review of the text (2026-12-01): "both are true"
    // after three conditions for joining becomes "the last two".
    {
      version: 'draft-3',
      effectiveDate: null,
      fingerprint: '333484ad1e58a1c7f1be1f7a649a3e0fe6371af9ea8c45d003ea5c3967369147',
      kind: 'change',
      whatChanged: 'site.terms.changeLog.conditionsNamed',
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
    },
  ],
  // `draft-1` was the label the settings carried before the notice was
  // written. The short notice has gained a sentence since, so the first
  // draft of the notice itself is the second version of those words.
  privacyNotice: [
    {
      version: 'draft-2',
      effectiveDate: null,
      fingerprint: 'c60e69c113f0898596c3663852472a4905cec309f232530f178abc3babe58814',
      kind: 'first',
      whatChanged: 'site.privacy.changeLog.first',
      agreedWordingChanged: true,
      freshAgreementNeeded: false,
    },
    // After the reviews of the first draft: the notice in two parts, and the
    // short notice of the sign-up screen saying who runs the service and
    // what the email company receives.
    {
      version: 'draft-3',
      effectiveDate: null,
      fingerprint: '9c732343a3f55040c0c7a16b3b33a7443b59fb6e941156b2323111928a4832cb',
      kind: 'change',
      whatChanged: 'site.privacy.changeLog.afterReview',
      agreedWordingChanged: true,
      freshAgreementNeeded: false,
    },
    // The record of which notices were emailed to each member, which the
    // command that sends them keeps with the account (task 5.1).
    {
      version: 'draft-4',
      effectiveDate: null,
      fingerprint: 'eecce2083dad4480bcd1ddabdc6abec7ad1d1737e0c66696392851bfe900ed64',
      kind: 'change',
      whatChanged: 'site.privacy.changeLog.noticesEmailed',
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
    },
    // The line in the list of requests keeps the address for 14 days also
    // when the founder deletes or suspends an account without being asked
    // (the founder's decision of 2026-12-01), so that a restore can apply
    // it again.
    {
      version: 'draft-5',
      effectiveDate: null,
      fingerprint: '8d051d15340dbf6fc11f2e1083ea05fb396988ffb09db331c3f0209200c83cdb',
      kind: 'change',
      whatChanged: 'site.privacy.changeLog.requestListWidened',
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
    },
    // After the second review of the text (2026-12-01): the list of
    // essential messages takes in messages about a member's own account, a
    // change of name and answers to what a member writes; the account item
    // says the notices emailed are recorded to show a member was told; the
    // repeated paragraph of the delete screen leaves the full list; small
    // corrections ("can include a code"). The sentence a person agrees to
    // is unchanged.
    {
      version: 'draft-6',
      effectiveDate: null,
      fingerprint: '0907ba78924a56a787a1279227cb40c918b84724ff0ffdeabeeda900592ce205',
      kind: 'change',
      whatChanged: 'site.privacy.changeLog.secondReview',
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
    },
    // The founder's decision of 2026-12-01: a breach notice also goes to
    // former members while the record of their deleted account is kept, and
    // that record notes which of those emails were sent. Room is made by
    // shortening four sentences. The sentence a person agrees to is
    // unchanged.
    {
      version: 'draft-7',
      effectiveDate: null,
      fingerprint: '589d2759c866896d4c04ca588d20d7daf80b06fa47d3d0f7393fc59a11a737a4',
      kind: 'change',
      whatChanged: 'site.privacy.changeLog.formerMembersTold',
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
    },
    // Decision 4 of harden-sign-in: the limit records also hold, for a count
    // of wrong codes, when it began and when the next try is allowed. A
    // draft, so nobody is told and there is no waiting period. The sentence
    // a person agrees to is unchanged.
    {
      version: 'draft-8',
      effectiveDate: null,
      fingerprint: 'cd61ee6a74ae953611cba58387ce4c215966db11aee2f9b17a6860b7969ca002',
      kind: 'change',
      whatChanged: 'site.privacy.changeLog.wrongCodes',
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
    },
    // After the third review of the text (2026-12-16): the delete screen,
    // which the notice repeats, says the record kept after deletion may be
    // used to email a former member if something goes wrong with their
    // details, and the paragraph after it no longer says "only"; the purpose
    // of the record of notices emailed is to show which notices were sent,
    // not only changes. The sentence a person agrees to is unchanged.
    {
      version: 'draft-9',
      effectiveDate: null,
      fingerprint: '5d12382368bbf7ff2a79eb90d5b53cd0da69620da0d97ca70b28f0372adfd87d',
      kind: 'change',
      whatChanged: 'site.privacy.changeLog.thirdReview',
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
    },
  ],
  ageDeclaration: [
    {
      version: 'draft-1',
      effectiveDate: null,
      fingerprint: 'c1d7c5198b3d6ecdf9f7d56fd3b8525ffbb52ede58c111cf70e224c4a3740dd9',
      kind: 'first',
      whatChanged: null,
      agreedWordingChanged: false,
      freshAgreementNeeded: false,
    },
  ],
} as const satisfies DocumentHistory;

/**
 * Whether profiles are on (decision 6 of `add-member-profiles`). It is
 * switched by a reviewed commit, and only once the terms and the privacy
 * notice in force describe profiles, are not drafts and have taken effect:
 * the API refuses to start otherwise (`profilesSwitchProblems`), and so does
 * the test that holds this file. Switching off is a commit setting it back
 * and a deploy.
 */
export const PROFILES_ON: boolean = false;

/** Whether a version is a draft: its label begins with `draft`. */
export { isDraftVersion };

/**
 * Whether any of the three is at a draft: the terms, the privacy notice, or
 * the age declaration, which the notice quotes. A deployment's build of the
 * public site shows both documents as drafts while one is
 * (`deploymentProblems` in `publication.ts`).
 */
export function anyDraftVersion(history: DocumentHistory = documentHistory): boolean {
  return versionedDocuments.some((document) =>
    isDraftVersion(currentVersion(document, history).version),
  );
}

/**
 * Whether a version of a document covers an addition: whether it, or a
 * version before it, says it adds it. The version is the current one when
 * none is named; a label that is not in the list covers nothing.
 */
export function versionCovers(
  document: VersionedDocument,
  addition: NoticeAddition,
  version: string = currentVersion(document).version,
  history: DocumentHistory = documentHistory,
): boolean {
  const versions: readonly DocumentVersion[] = history[document];
  const until = versions.findIndex((entry) => entry.version === version);
  if (until === -1) return false;
  return versions.slice(0, until + 1).some((entry) => entry.adds?.includes(addition) === true);
}

/**
 * What stops profiles being switched on, one sentence each and empty when
 * nothing does: the terms or the privacy notice in force is a draft, has
 * not taken effect on `today` (a date in India), or does not describe
 * profiles. "In force" is the current version of each, which is what a
 * deployment serves (`documentVersionVariables`).
 */
export function profilesSwitchProblems(
  today: DocumentDate,
  history: DocumentHistory = documentHistory,
): string[] {
  const problems: string[] = [];
  for (const document of documentIds) {
    const current = currentVersion(document, history);
    const name = `${document} ${current.version}`;
    if (isDraftVersion(current.version) || current.effectiveDate === null) {
      problems.push(`${name} is a draft: approve and publish a version that describes profiles`);
    } else if (current.effectiveDate > today) {
      problems.push(`${name} takes effect on ${current.effectiveDate}, after ${today}`);
    }
    if (!versionCovers(document, 'profiles', current.version, history)) {
      problems.push(`${name} does not describe profiles: no version adds them`);
    }
  }
  return problems;
}

/**
 * Whether a member's profile agreement, given at these versions of the
 * terms and the privacy notice, must be given again before their next save:
 * a version after the one agreed to, up to the current one, asks for fresh
 * agreement from everyone or from members with a profile. A version that is
 * no longer in the list, such as a draft removed on approval, asks for it
 * too.
 */
export function profileAgreementNeedsRenewal(
  agreedTo: Readonly<Record<DocumentId, string>>,
  history: DocumentHistory = documentHistory,
): boolean {
  return documentIds.some((document) => {
    const versions: readonly DocumentVersion[] = history[document];
    const at = versions.findIndex((entry) => entry.version === agreedTo[document]);
    if (at === -1) return true;
    return versions
      .slice(at + 1)
      .some(
        (entry) => entry.freshAgreementNeeded === true || entry.freshAgreementNeeded === 'profiles',
      );
  });
}

/** The date in India at a moment, as `2026-12-05`: the day a document's effective date is compared with. */
export function dateInIndia(now: Date): DocumentDate {
  const INDIA_UTC_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
  return new Date(now.getTime() + INDIA_UTC_OFFSET_MS).toISOString().slice(0, 10) as DocumentDate;
}

/** The current version of one of the three: the last of its list. */
export function currentVersion(
  document: VersionedDocument,
  history: DocumentHistory = documentHistory,
): DocumentVersion {
  const versions = history[document];
  return versions[versions.length - 1] ?? versions[0];
}

/** The current version label of each. */
export function documentVersions(
  history: DocumentHistory = documentHistory,
): Readonly<Record<VersionedDocument, string>> {
  return {
    terms: currentVersion('terms', history).version,
    privacyNotice: currentVersion('privacyNotice', history).version,
    ageDeclaration: currentVersion('ageDeclaration', history).version,
  };
}

/**
 * The setting that tells the service each version, in the API's
 * configuration. A deployment's web image build sets each from this file
 * (deploy/tools/settings.mjs), and refuses one given to it that differs.
 */
export const documentVersionSettings = {
  terms: 'DOCUMENT_TERMS_VERSION',
  privacyNotice: 'DOCUMENT_PRIVACY_NOTICE_VERSION',
  ageDeclaration: 'DOCUMENT_AGE_DECLARATION_VERSION',
} as const satisfies Record<VersionedDocument, string>;

/**
 * The three settings with the current versions as their values: what a
 * deployment's API is configured with, by deploy/tools/settings.mjs, in the
 * same build that renders the pages.
 */
export function documentVersionVariables(
  history: DocumentHistory = documentHistory,
): Readonly<Record<(typeof documentVersionSettings)[VersionedDocument], string>> {
  const versions = documentVersions(history);
  return {
    DOCUMENT_TERMS_VERSION: versions.terms,
    DOCUMENT_PRIVACY_NOTICE_VERSION: versions.privacyNotice,
    DOCUMENT_AGE_DECLARATION_VERSION: versions.ageDeclaration,
  };
}

/**
 * The names of the two `<meta>` elements by which each document's page says
 * which document it is and the version of the text it was built from (task
 * 6.1 of `add-terms-and-privacy-notice`). They are for checks, not readers:
 * a deployment's build compares them with the versions it gives the API
 * (deploy/tools/export-site.mjs), and the one-origin journey compares them
 * with the versions the API serves. A draft's page carries them too. It still
 * shows no version and presents nothing as in force: a `<meta>` element is
 * not shown.
 */
export const documentPageMeta = {
  document: 'document-id',
  version: 'document-version',
} as const;

const DRAFT_LABEL = /^draft-[1-9][0-9]*$/;
const DATED_LABEL = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const FINGERPRINT = /^[0-9a-f]{64}$/;

/**
 * The day a version was published: the date its label is. `null` for a
 * draft, which never is, and for a label that is not a date.
 */
export function publishedDateOf(version: Pick<DocumentVersion, 'version'>): DocumentDate | null {
  return DATED_LABEL.test(version.version) ? (version.version as DocumentDate) : null;
}

/** A date a number of days after another, or `null` when the first is not a real date. */
function daysAfter(date: string, days: number): string | null {
  const start = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || !start.toISOString().startsWith(date)) return null;
  return new Date(start.getTime() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * How a version stands on a given day: a draft, which is never in force; in
 * force; or approved and published but not yet in force, which is when a
 * page says "takes effect on" and names the version that applies until then.
 */
export function versionStanding(
  version: { readonly isDraft: boolean; readonly effectiveDate: DocumentDate | null },
  today: DocumentDate,
): 'draft' | 'inForce' | 'notYetInForce' {
  if (version.isDraft || version.effectiveDate === null) return 'draft';
  return version.effectiveDate <= today ? 'inForce' : 'notYetInForce';
}

/**
 * What is wrong with the lists of versions, one sentence for each problem;
 * empty when nothing is. A label is `draft-` and a number or a date; no
 * label is used twice; a draft has no date on which it took effect and
 * every other version has one, not before the date it is named for; an
 * approved version that changes something takes effect at least
 * `noticeDays` after the date it is named for, because members are told
 * that day and are promised that long; and every version but one that is
 * being raised, which is the last, has a fingerprint.
 */
export function versionHistoryProblems(
  history: DocumentHistory = documentHistory,
  noticeDays: number = statedNumbers.changeNoticeDays,
): string[] {
  const problems: string[] = [];
  for (const document of versionedDocuments) {
    const versions = history[document];
    const seen = new Set<string>();
    versions.forEach((entry, index) => {
      const name = `${document} ${entry.version}`;
      const draft = isDraftVersion(entry.version);
      if (!(draft ? DRAFT_LABEL : DATED_LABEL).test(entry.version)) {
        problems.push(`${name}: a version is draft- and a number, or a date such as 2026-12-05`);
      }
      if (seen.has(entry.version)) problems.push(`${name}: the label is used twice`);
      seen.add(entry.version);
      if (draft && entry.effectiveDate !== null) {
        problems.push(`${name}: a draft never takes effect, so it has no date`);
      }
      // Members are told of a change before it takes effect, so the day a
      // version takes effect can be later than the date it is named for.
      const effective = entry.effectiveDate;
      if (
        !draft &&
        (effective === null || !DATED_LABEL.test(effective) || effective < entry.version)
      ) {
        problems.push(
          `${name}: an approved version has the date it takes effect, which is not before the date it is named for`,
        );
      }
      // An ordinary change: told on the day in the label, in force no
      // sooner than the promised days later. Not the first version, not a
      // correction, and not a change that had to come sooner.
      if (!draft && entry.kind === 'change' && effective !== null) {
        const earliest = daysAfter(entry.version, noticeDays);
        if (earliest !== null && effective < earliest) {
          problems.push(
            `${name}: it changes something, so it takes effect at least ${String(noticeDays)} days after the date it is named for, which is ${earliest} or later`,
          );
        }
      }
      const last = index === versions.length - 1;
      if (entry.fingerprint === '' ? !last : !FINGERPRINT.test(entry.fingerprint)) {
        problems.push(`${name}: it has no fingerprint`);
      }
      if ((index === 0) !== (entry.kind === 'first')) {
        problems.push(`${name}: the first version of the list, and only that one, is the first`);
      }
      if (entry.adds !== undefined && document === 'ageDeclaration') {
        problems.push(`${name}: the age declaration describes nothing that a version adds`);
      }
      if (
        entry.freshAgreementNeeded === 'profiles' &&
        !versionCovers(document, 'profiles', entry.version, history)
      ) {
        problems.push(
          `${name}: it asks for fresh agreement to profiles, which it does not describe`,
        );
      }
      if (document === 'ageDeclaration' ? entry.whatChanged !== null : entry.whatChanged === null) {
        problems.push(
          document === 'ageDeclaration'
            ? `${name}: no page lists the versions of the age declaration`
            : `${name}: it does not say what changed`,
        );
      }
    });
  }
  return problems;
}

/**
 * Whether the text behind a fingerprint is the text of the current version.
 * `null` when it is. Otherwise what to do, as the message of the test that
 * asks: raise the version, or, for a version that was just added and has no
 * fingerprint yet, store the one given.
 *
 * `fingerprint` is the SHA-256, in hexadecimal, of what
 * `documentFingerprintInput` returns for the document at its current
 * version.
 */
export function versionProblem(
  document: VersionedDocument,
  fingerprint: string,
  history: DocumentHistory = documentHistory,
): string | null {
  const current = currentVersion(document, history);
  if (current.fingerprint === fingerprint) return null;
  const where = 'packages/i18n/src/documents/versions.ts';
  if (current.fingerprint === '') {
    return (
      `${document} ${current.version} has no fingerprint yet. Read the text it stands for, ` +
      `and if it is what you mean, store this as its fingerprint in ${where}: ${fingerprint}`
    );
  }
  return (
    `The text of ${document} changed and its version did not: raise the version. ` +
    `What people were shown under ${current.version} is no longer what is written: an entry of the message catalogue, ` +
    `a period or a fact it states, or its layout changed. ` +
    `Add an entry at the end of the list for ${document} in ${where}, with a new version, what changed, and fingerprint: ''. ` +
    `Then run this test again to be given the fingerprint to store. ` +
    `Do not change the entry of ${current.version}: agreements recorded at that version stand for the old words.`
  );
}
