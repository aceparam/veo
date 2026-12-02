import type { DocumentHistory, DocumentVersion } from '../versions.ts';
import { documentHistory } from '../versions.ts';
import type { DocumentCatalogues, DocumentMessageKey } from '../catalogues.ts';
import { documentCatalogues } from '../catalogues.ts';
import { renderPrivacyNotice } from '../privacy-notice.ts';
import type { DocumentSources, RenderOptions } from '../rendering.ts';
import { renderTerms } from '../terms.ts';

/**
 * PENDING TEXT: the privacy notice and the terms as they will be once the
 * versions that describe profiles are published (task 4.1 and decision 12
 * of `add-member-profiles`). NOTHING SERVED READS THIS FILE.
 *
 * The documents in force are the last entries of `../versions.ts`, rendered
 * from the one catalogue in `../en.ts`, and a deployment serves exactly
 * those: its pages, the versions its API records with each agreement, and
 * the preview of the public site. A draft that describes profiles cannot go
 * there while profiles are off, because members would agree to a notice
 * describing something that does not exist. So the text is written here,
 * beside the catalogue, and reviewed, measured and fingerprinted from here:
 *
 * - `documentEntries`: entries of `../en.ts` that the new versions reword,
 *   and the entries they add;
 * - `versions`: the entries the new versions will have at the end of each
 *   list of `../versions.ts`, with their fingerprints;
 * - `noticeEntries`: entries of `../../notices/en.ts` (the emails to every
 *   member) that change with them;
 * - `screenEntries`: entries of `../../en.ts` (the screens) that change
 *   with them;
 * - `limits`: the limits the published documents are held to, where they
 *   differ from `documentLimits`.
 *
 * Only tests import this file (`test/pending-profiles.test.ts` holds that).
 * Publishing it is one commit that moves each part where it belongs; the
 * README says how ("Text written before it is published").
 */

/** An entry a version adds is not yet a key the compiler knows. */
const entry = (key: string): DocumentMessageKey => key as DocumentMessageKey;

/**
 * The documents' entries: those reworded, under the key they replace, and
 * those added. Every one is under `site.privacy.` or `site.terms.`.
 */
export const documentEntries = {
  // ── The privacy notice: sentences that profiles make false ──────────────
  // Privacy and legal reviews of 2026-12-02 (B3, B4). "In short" stays within
  // its 160 words: the first line is shorter by as much as the fifth grows.
  'site.privacy.inShort.kept':
    'We ask only for your email address, and record what you agreed to and when you sign in. A profile is your choice.',
  'site.privacy.inShort.whoCanSee':
    'On our side only {responsibleName} can see your details; every signed-in member sees your profile.',
  'site.privacy.group.whileYouHaveAnAccount':
    'For as long as you have an account we keep your email address, what you agreed to and your profile, if you make one.',
  'site.privacy.group.withinADay':
    'Unused codes and counts of sign-in and profile requests are deleted within a day.',
  // The removed copy is in this group: kept for a time, tied to no account.
  'site.privacy.group.afterDeletion':
    'After you delete your account one record is kept for {closedDays} days. A profile we remove for breaking our terms is kept for {removedDays} days.',
  // Without "never" (the claims list): a name is asked for, on a profile.
  'site.privacy.whatWeKeep.notKept':
    'We do not ask for your phone number, date of birth or location, or for a name unless you make a profile, and there are no passwords.',
  'site.privacy.whoCanSee.who':
    "Apart from your profile, which every signed-in member can see, one person on our side can see your details: {responsibleName}. No other person works on {productName}. {responsibleName} does not look at members' details as a matter of course, but can when it is needed to run the service or answer you.",
  'site.privacy.whoCanSee.sharing':
    'We do not sell your details. Apart from showing your profile to members, we give them to nobody except the companies named in this notice, which need them to run the service, and in two other cases. We give details to a court or an authority when the law makes us. And we may show a lawyer or a court the record of what you agreed to if there is a dispute with you.',
  // The removal email and the three-monthly reminder of the rules (legal B2,
  // compliance S2 and S4), in a sentence of their own: the first is already
  // the longest of the notice.
  'site.privacy.essentialMessages.what':
    'Essential messages are: codes to sign in or to confirm deleting your account; notice of a change to the terms, this notice or our name; notice that the pilot is ending or a company is taking over; telling you if something has gone wrong with your details; and messages about your own account, such as a suspension. They also include a reminder of the rules for profiles every three months and, if we remove your profile, an email saying why. We also answer what you write to us. We send nothing else: no newsletters and no advertising.',
  // The counts per member are under a keyed hash of the account number.
  'site.privacy.codedForm.how':
    'To count sign-in attempts and profile requests we do not store an email address, an internet address or an account number. We store a coded form of each, made with a key that changes every day. The coded form cannot be turned back, but someone with our key could check a guess against it, so we treat it as personal data and delete it within a day.',
  'site.privacy.item.agreements.holds':
    'Each box you ticked when you joined or when you first saved a profile, the versions you were shown and the time.',
  'site.privacy.item.limitCounts.name': 'counts of sign-in and profile requests',
  'site.privacy.item.limitCounts.holds':
    'A coded form of an email address, an internet address or an account number, the hour the count began and the count. Deleted within a day.',

  // ── The privacy notice: what profiles add ───────────────────────────────
  // The privacy review's wording for the section (2026-12-02), with the
  // note and the city it named left out: a profile has four fields.
  'site.privacy.yourProfile.heading': 'Your profile',
  'site.privacy.yourProfile.what':
    'A profile is your choice. It holds a name you choose and, only if you add them, your former employer, your role and the year you left. We use it for one purpose: so that other members can recognise you. We do not check what it says.',
  'site.privacy.yourProfile.who':
    'Every signed-in member can see all of it, and so can tell that you are a member, even members who have no profile of their own. Nobody who is not signed in can see it, and search engines are told not to show it. We record nothing about who looks at it.',
  'site.privacy.yourProfile.choices':
    'You agree to this in the app when you first save a profile. Change it or delete it on the Your profile page at any time; deleting it withdraws your agreement and your account stays. We keep only the latest version. Backup copies keep it for about a week longer.',
  // The inventory's `shownTo`, as a sentence after what an item holds.
  'site.privacy.shownTo.signedInMembers':
    'Every signed-in member can see it, unless we have hidden it or your account is suspended.',
  'site.privacy.purpose.recogniseEachOther': 'so that other members can recognise you',
  'site.privacy.item.profile.name': 'your profile',
  'site.privacy.item.profile.holds':
    'If you make one: what the section on your profile says it holds, a number for it, whether we have hidden it, and when it was made and last changed. No earlier versions.',
  // Kept because a rule may ask for it (IT Rules 3(1)(g), pending the
  // lawyer): the item's purposes say so in its "Why".
  'site.privacy.item.removedProfile.name': 'a profile we removed',
  'site.privacy.item.removedProfile.holds':
    'If we remove your profile for breaking our terms: what it said, and why and when we removed it, not linked to your account. Only {responsibleName} can read it. Kept for {removedDays} days, then deleted.',
  'site.privacy.changeLog.profiles':
    'A draft that adds profiles: what one holds, who can see it, the agreement to show it, and the copy we keep of a profile we remove.',

  // ── The terms ───────────────────────────────────────────────────────────
  // Legal review of 2026-12-02 (B4): what a member shows inside the service
  // may be learnt there, and the rule outlasts leaving (S6).
  'site.terms.whatYouMustNotDo.findMembers':
    'try to find out whether someone is a member, except from what {productName} shows you, or tell anyone outside it that someone is one without their permission',
  'site.terms.leaving.ends':
    'When your account is deleted, this agreement ends. Three things carry on: you still must not tell others who is a member or what a profile said, the section on what we promise still applies, and we may still use feedback you gave.',
  // The legal review's "Profiles" section (S1). The terms speak of personal
  // data only in "Your data", so the list says "anything about another
  // person" where the review said "others' details".
  'site.terms.profiles.heading': 'Profiles',
  'site.terms.profiles.what':
    'You may make a profile, which every signed-in member can see. Write only about yourself, under a name you are known by.',
  'site.terms.profiles.lead': 'On a profile, do not:',
  'site.terms.profiles.notSomeoneElse': 'pretend to be someone else',
  'site.terms.profiles.notFalse':
    'write anything you know to be false or misleading, including about where you worked or when you left',
  'site.terms.profiles.notAccusing': 'accuse or insult a person or an organisation',
  'site.terms.profiles.notContactDetails':
    'add a phone number, an address, a link, or anything about another person',
  'site.terms.profiles.notPrivate': 'write anything your exit agreement asks you to keep private',
  'site.terms.profiles.notAbusive': 'write anything abusive, threatening or unlawful',
  'site.terms.profiles.licence':
    'What you write stays yours. You let us store it and show it to signed-in members, only to run {productName}, until you or we remove it.',
  'site.terms.profiles.noCopy':
    'Do not copy, screenshot or pass on outside {productName} what a profile says, unless that member agrees.',
  'site.terms.profiles.notChecked':
    'We do not check what profiles say. An employer named on a profile is named by that member, and {productName} is not connected with any employer.',
  'site.terms.profiles.removal':
    'If a profile breaks these terms, we may hide it at once while we look into it, or remove it, and we will tell its member by email why. To disagree, write to {contactAddress}.',
  // The grievance officer of the intermediary rules (legal B2, compliance
  // S2). The hour-based timelines are the runbook's, not the terms'.
  'site.terms.profiles.complaints':
    'To complain about a profile, use "Report this profile" on it or write to {contactAddress}. {responsibleName} handles these complaints as our grievance officer and decides each within {grievanceDecisionDays} days.',
  'site.terms.changeLog.profiles':
    'A draft that adds profiles: what you may write on yours, what we may do with it, and how to complain about one.',
} as const satisfies Readonly<Record<string, string>>;

/**
 * The emails to every member (`../../notices/en.ts`) that change with these
 * versions: the breach email names everything held, which now includes a
 * profile (compliance S4). A former member's profile was deleted with the
 * account, and a removed copy is tied to no account, so that email is
 * unchanged.
 */
export const noticeEntries = {
  'notice.breach.whatItMeans':
    'What we hold about you is your email address, when you joined and signed in, the versions of what you agreed to and which notices we sent you; your profile, if you made one; your messages, if you wrote to us; and, at our email service, the emails we sent you in the last {emailServiceDays} days. "What happened", above, says which of these were affected. Depending on what happened, someone who should not have seen them may have, or they may have been changed or lost. Someone may now know that you are a member. They could write to you pretending to be us.',
} as const satisfies Readonly<Record<string, string>>;

/**
 * The screens' entries (`../../en.ts`) that change with these versions: the
 * delete screen says the profile goes with the account (the
 * `member-profiles` spec, "Deleting the account"). The screens' catalogue
 * is the member app's, so this moves there with whoever builds the screens.
 */
export const screenEntries = {
  'member.deleteAccount.removed':
    'If you delete your account, we remove it straight away, with your profile if you made one. You are signed out on every phone and computer, and your email address can no longer be used to sign in.',
} as const satisfies Readonly<Record<string, string>>;

/**
 * The entries the two versions will have at the end of their lists in
 * `../versions.ts`. Neither needs fresh agreement in the app: nobody can
 * have agreed to show a profile before the first version that describes
 * profiles, every profile is agreed to when it is first saved, and members
 * without one have nothing new to agree to. The change email still goes to
 * everyone. The words agreed to at sign-up do not change.
 *
 * The fingerprints are of the text as rendered from this file, and stay the
 * same when it is moved into `../en.ts`: the label is part of what is
 * fingerprinted, and the entries are taken in order of name.
 */
export const versions = {
  terms: {
    version: 'draft-4',
    effectiveDate: null,
    fingerprint: '37148b1370a70105a86b125a82c8d6ffbeeef0b79e5598d8257fd59a35aae476',
    kind: 'change',
    whatChanged: entry('site.terms.changeLog.profiles'),
    agreedWordingChanged: false,
    freshAgreementNeeded: false,
    adds: ['profiles'],
  },
  privacyNotice: {
    version: 'draft-8',
    effectiveDate: null,
    fingerprint: 'dfc41b9f73096cf5d2a8e9aab4e16d2de9b5c5b25930ac4dd6034b5d960f0b23',
    kind: 'change',
    whatChanged: entry('site.privacy.changeLog.profiles'),
    agreedWordingChanged: false,
    freshAgreementNeeded: false,
    adds: ['profiles'],
  },
} as const satisfies Readonly<Record<'terms' | 'privacyNotice', DocumentVersion>>;

/**
 * The limits the published documents are held to where they differ from
 * `documentLimits`, raised for profiles rather than cutting reviewed wording
 * (decided under the founder's standing instruction on 2026-12-02, recorded
 * in the design of `add-member-profiles`): the main part of the notice
 * 1,700 words (from 1,500), the whole notice 4,100 (from 3,700) and the
 * terms 1,250 (from 1,000). `documentLimits` takes them, with the floors of
 * its tests, when this text is published.
 */
export const limits = {
  noticeMainWords: 1700,
  noticeWords: 4100,
  termsWords: 1250,
} as const;

/** The history with the two pending versions at the end. */
export const pendingHistory: DocumentHistory = {
  ...documentHistory,
  terms: [...documentHistory.terms, versions.terms],
  privacyNotice: [...documentHistory.privacyNotice, versions.privacyNotice],
};

/** What the documents are rendered from once this text is published. */
export const pendingSources: Partial<DocumentSources> = {
  catalogues: {
    en: { ...documentCatalogues.en, ...documentEntries },
  } satisfies DocumentCatalogues,
  history: pendingHistory,
};

/** The privacy notice as it will read once this text is published. */
export function renderPendingPrivacyNotice(options: RenderOptions = {}) {
  return renderPrivacyNotice({ ...options, sources: { ...pendingSources, ...options.sources } });
}

/** The terms as they will read once this text is published. */
export function renderPendingTerms(options: RenderOptions = {}) {
  return renderTerms({ ...options, sources: { ...pendingSources, ...options.sources } });
}
