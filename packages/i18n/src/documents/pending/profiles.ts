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
    'On our side only {responsibleName} can see your details; every signed-in member can see your profile.',
  'site.privacy.group.whileYouHaveAnAccount':
    'For as long as you have an account we keep your email address, what you agreed to and your profile, if you make one.',
  'site.privacy.group.withinADay':
    'Unused codes and counts of sign-in and profile requests are deleted within a day.',
  // The removed copy is in this group: kept for a time, tied to no account.
  // A copy is kept only of a profile removed under the terms or on an order
  // (the legal, privacy and compliance reviews of task 4.2, B1 and P2); a
  // profile deleted at its member's request is deleted with no copy.
  'site.privacy.group.afterDeletion':
    'After you delete your account one record is kept for {closedDays} days. A profile we remove for breaking our terms, or on an official order, is kept for {removedDays} days.',
  // Without "never" (the claims list): a name is asked for, on a profile.
  'site.privacy.whatWeKeep.notKept':
    'We do not ask for your phone number, date of birth or location, or for a name unless you make a profile, and there are no passwords.',
  'site.privacy.whoCanSee.who':
    "Apart from your profile, which every signed-in member can see, one person on our side can see your details: {responsibleName}. No other person works on {productName}. {responsibleName} does not look at members' details as a matter of course, but can when it is needed to run the service or answer you.",
  'site.privacy.whoCanSee.sharing':
    'We do not sell your details. Apart from showing your profile to members, we give them to nobody except the companies named in this notice, which need them to run the service, and in two other cases. We give details to a court or an authority when the law makes us. And we may show a lawyer or a court the record of what you agreed to if there is a dispute with you.',
  // The email on hiding or removing a profile and the three-monthly reminder
  // of the rules (legal B2, privacy S2, compliance P3 and S2), in a sentence
  // of their own: the first is already the longest of the notice.
  'site.privacy.essentialMessages.what':
    'Essential messages are: codes to sign in or to confirm deleting your account; notice of a change to the terms, this notice or our name; notice that the pilot is ending or a company is taking over; telling you if something has gone wrong with your details; and messages about your own account, such as a suspension. They also include a reminder of the rules for profiles every three months and, if we hide or remove your profile, an email saying why. We also answer what you write to us. We send nothing else: no newsletters and no advertising.',
  // The counts per member are under a keyed hash of the account number.
  'site.privacy.codedForm.how':
    'To count sign-in attempts and profile requests we do not store an email address, an internet address or an account number. We store a coded form of each, made with a key that changes every day. The coded form cannot be turned back, but someone with our key could check a guess against it, so we treat it as personal data and delete it within a day.',
  // Privacy review of task 4.2 (S1).
  'site.privacy.item.agreements.holds':
    'Each box you ticked when you joined or agreed to show a profile, the versions you were shown and the time.',
  'site.privacy.item.limitCounts.name': 'counts of sign-in and profile requests',
  // With the wording of draft-8 for wrong codes (decision 4 of harden-sign-in),
  // unchanged in draft-9.
  'site.privacy.item.limitCounts.holds':
    'A coded form of an email address, an internet address or an account number, the count, when it began and when you may try again. Deleted within a day.',
  // A complaint about a profile reaches the contact mailbox (compliance P4).
  'site.privacy.item.contactMessages.holds':
    'Your email address, name and messages between us, and any complaint someone makes about your profile, with its address. Deleted {threadDays} days after the matter is closed.',
  // A hidden, removed or deleted profile is a line of the list, so that a
  // restore can apply it again (privacy S3, compliance P4; the runbook's
  // section 24.11).
  'site.privacy.item.requestList.holds':
    'A list of requests and of things that went wrong: the date, what was asked and what was done. When we delete or suspend your account, or hide, remove or delete your profile, whether you asked or not, the line also holds your email address for {addressDays} days, so that we can do it again if we restore a backup copy. Then we strike the address out. The line itself is deleted after {lineDays} days.',

  // ── The privacy notice: what profiles add ───────────────────────────────
  // The privacy review's wording for the section (2026-12-02), with the
  // note and the city it named left out: a profile has four fields.
  'site.privacy.yourProfile.heading': 'Your profile',
  'site.privacy.yourProfile.what':
    'A profile is your choice. It holds a name you choose and, only if you add them, your former employer, your role and the year you left. We use it for one purpose: so that other members can recognise you. We do not check that it is true.',
  'site.privacy.yourProfile.who':
    'Every signed-in member can see all of it, and so can tell that you are a member, even members who have no profile of their own. Nobody who is not signed in can see it, and search engines are told not to show it. We record nothing about who looks at it.',
  // Privacy review of task 4.2 (B2): a profile is shown only while a current
  // agreement exists, so after a restore it is shown to nobody until its
  // member agrees again. How long backup copies keep it is in their item.
  'site.privacy.yourProfile.choices':
    'You agree to this in the app when you first save a profile. Change or delete it on the Your profile page at any time; deleting it withdraws and deletes your agreement; your account stays. We keep only the latest version. If we restore a backup copy, your profile is shown to nobody until you check it and agree again.',
  // The inventory's `shownTo`, as a sentence after what an item holds.
  'site.privacy.shownTo.signedInMembers':
    'Every signed-in member can see it, unless we have hidden it or your account is suspended.',
  'site.privacy.purpose.recogniseEachOther': 'so that other members can recognise you',
  'site.privacy.item.profile.name': 'your profile',
  'site.privacy.item.profile.holds':
    'If you make one: what the section on your profile says it holds, a number for it, whether we have hidden it, and when it was made and last changed. No earlier versions.',
  // Kept because a rule may ask for it (IT Rules 3(1)(g), pending the
  // lawyer): the item's purposes say so in its "Why". Only for a profile
  // removed under the terms or on an order, and longer only if a court or
  // an authority lawfully asks (the reviews of task 4.2: B1, P2, P5).
  'site.privacy.item.removedProfile.name': 'a profile we removed',
  'site.privacy.item.removedProfile.holds':
    'If we remove your profile for breaking our terms, or on an official order: what it said, and why and when we removed it, not linked to your account. Only {responsibleName} can read it. Kept for {removedDays} days, then deleted, unless a court or an authority lawfully asks us to keep it longer.',
  // The hold the operator puts on an account when hiding its profile, so
  // that deleting the profile and making a new one does not undo the hiding
  // (the security review of task 2.7). Kept at most while the account
  // exists, as the item says after this, and usually less.
  'site.privacy.item.profileHold.name': 'a hold on your profile',
  'site.privacy.item.profileHold.holds':
    'If we hide your profile: why and when, until we show, remove or delete it. A profile you make meanwhile is hidden too.',
  'site.privacy.changeLog.profiles':
    'A draft that adds profiles: what one holds, who can see it, the agreement to show it, and the copy we keep of a profile we remove.',

  // ── The terms ───────────────────────────────────────────────────────────
  // Legal review of 2026-12-02 (B4): what a member shows inside the service
  // may be learnt there, and the rule outlasts leaving (S6).
  'site.terms.whatYouMustNotDo.findMembers':
    'try to find out whether someone is a member, except from what {productName} shows you, or tell anyone outside it that someone is one without their permission',
  // With the permission exception (legal review of task 4.2, S4).
  'site.terms.leaving.ends':
    "When your account is deleted, this agreement ends. Three things carry on. You still must not tell others who is a member, or what a profile said, without that member's permission. The section on what we promise still applies, and we may still use feedback you gave.",
  // The legal review's "Profiles" section (S1). The terms speak of personal
  // data only in "Your data", so the list says "anything about another
  // person" where the review said "others' details".
  'site.terms.profiles.heading': 'Profiles',
  'site.terms.profiles.what':
    'You may make a profile, which every signed-in member can see. Write only about yourself, under a name you are known by.',
  // Compliance review of task 4.2 (P1): the agreement in the app is to this section.
  'site.terms.profiles.agreeing':
    'When you first save a profile, you are asked in the app to agree to this section.',
  'site.terms.profiles.lead': 'On a profile, do not:',
  'site.terms.profiles.notSomeoneElse': 'pretend to be someone else',
  'site.terms.profiles.notFalse':
    'write anything you know to be false or misleading, including about where you worked or when you left',
  'site.terms.profiles.notAccusing': 'accuse or insult a person or an organisation',
  // Legal review of task 4.2, nits: an email or postal address, and an
  // agreement with a former employer.
  'site.terms.profiles.notContactDetails':
    'add a phone number, an email or postal address, a link, or anything about another person',
  'site.terms.profiles.notPrivate':
    'write anything an agreement with a former employer asks you to keep private',
  'site.terms.profiles.notAbusive': 'write anything abusive, threatening or unlawful',
  // The categories of IT Rules 3(1)(b) that a profile could fall into
  // (compliance review of task 4.2, S1). Whether the list must be given in
  // full is a question for the lawyer.
  'site.terms.profiles.notProhibited':
    "write anything that belongs to someone else or infringes their rights, is obscene, harms a child, promotes hatred or violence against any group, threatens India's unity, security or public order, or contains harmful code",
  // The copies kept are the removed profile and the backups (legal S2).
  'site.terms.profiles.licence':
    'What you write stays yours. You let us store it and show it to signed-in members, only to run {productName}, until you or we remove it, and keep copies as the privacy notice says.',
  'site.terms.profiles.noCopy':
    "Do not copy, screenshot or pass on outside {productName} what a profile says without that member's permission.",
  'site.terms.profiles.notChecked':
    'We do not check that what profiles say is true. An employer named on a profile is named by that member, and {productName} is not connected with any employer.',
  // The reasons the operator's commands offer are the rules above and an
  // order (legal B2, privacy B1, compliance P2); hiding sends an email too,
  // unless the law forbids telling the member (legal B2, compliance P3).
  // Disagreeing with a decision is a complaint, in the paragraph below.
  'site.terms.profiles.removal':
    'If a profile breaks these terms, or a court or an authority orders it, we may hide or remove it. We will email its member why, unless the law stops us.',
  // The reminder the 2026 amendment of the IT Rules asks for (compliance S2).
  'site.terms.profiles.reminder':
    'Every three months we email you a reminder of these rules. Breaking them can lead to removal or suspension, and some breaches are offences we must report to the authorities.',
  // The grievance officer of the intermediary rules (legal B2 and S1,
  // compliance S2 and S3): complaints about a profile and about our decision
  // on one. The shorter timelines of the rules (36 hours for unlawful
  // content, 2 hours for impersonation, 3 hours for an order, 72 hours for
  // an information request) are the runbook's, not the terms'. Whether to
  // add a sentence on appeal to the Grievance Appellate Committee is a
  // question for the lawyer (design.md, review of task 4.2), not text.
  'site.terms.profiles.complaints':
    'To complain about a profile, or about our decision on one, use "Report this profile" on it or write to {contactAddress}. {responsibleName} handles these complaints as our grievance officer, acknowledges each within {grievanceAcknowledgeHours} hours, and tells you the decision within {grievanceDecisionDays} days.',
  'site.terms.changeLog.profiles':
    'A draft that adds profiles: what you may write on yours, what we may do with it, and how to complain about one.',
} as const satisfies Readonly<Record<string, string>>;

/**
 * The emails to every member (`../../notices/en.ts`) that change with these
 * versions. The breach email names everything held, which now includes a
 * profile and the copy of one we removed, in a sentence of its own because
 * either may or may not exist (compliance S4, privacy S4). A former
 * member's profile was deleted with the account, but a copy we removed is
 * kept for its own period, so that email names it too. After a restore,
 * every profile is shown to nobody until its member agrees again (privacy
 * B2), and a profile deleted in the app since the backup is back: the
 * restore email, sent to every member after any restore while profiles
 * exist, says so (the runbook's restore procedure).
 */
export const noticeEntries = {
  'notice.breach.whatItMeans':
    'What we hold about you is your email address, when you joined and signed in, the versions of what you agreed to and which notices we sent you, and, at our email service, the emails we sent you in the last {emailServiceDays} days. We may also hold your profile or our copy of one we removed, and your messages if you wrote to us. "What happened", above, says which of these were affected. Depending on what happened, someone who should not have seen them may have, or they may have been changed or lost. Someone may now know that you are a member. They could write to you pretending to be us.',
  'notice.breach.formerMember.whatItMeans':
    'What we still hold about you is the record of your deleted account: your email address, when you joined and when you deleted it, and the versions of what you agreed to; and, at our email service, the emails we sent you in the last {emailServiceDays} days. We may also hold our copy of a profile of yours that we removed, and your messages if you wrote to us. "What happened", above, says which of these were affected. Depending on what happened, someone who should not have seen them may have, or they may have been changed or lost. Someone may now know that you were a member. They could write to you pretending to be us.',
  'notice.restore.otherwise':
    'If you did not, you do not need to do anything about your account. If you had a profile, or deleted one between those days, it is shown to nobody until you check it on the Your profile page and agree again. You can delete it there.',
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
    fingerprint: 'c991fdc2e84c9488e0ee27b74141245d056577cf8f8f07b2c8cfda08bf6741db',
    kind: 'change',
    whatChanged: entry('site.terms.changeLog.profiles'),
    agreedWordingChanged: false,
    freshAgreementNeeded: false,
    adds: ['profiles'],
  },
  privacyNotice: {
    version: 'draft-10',
    effectiveDate: null,
    fingerprint: 'c060f92532365e771a066ce74d519eeafb4c065032316b1fac50a24a7377904d',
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
 * 1,700 words (from 1,500), the whole notice 4,175 (from 3,700) and the
 * terms 1,325 (from 1,000). `documentLimits` takes them, with the floors of
 * its tests, when this text is published.
 *
 * The fixes of the review of task 4.2 (2026-12-02) took the text over the
 * limits first raised (whole notice 4,100, terms 1,250). The limits were
 * raised again rather than cutting reviewed wording (recorded in the design
 * under the founder's standing instruction, 2026-12-02); the whole notice
 * leaves room for the profile box, which the notice quotes at publication.
 */
export const limits = {
  noticeMainWords: 1700,
  noticeWords: 4175,
  termsWords: 1325,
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
