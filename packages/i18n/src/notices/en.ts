/**
 * English wording of the emails sent to every member by the operator's
 * `members:notify` command (task 5.1 of `add-terms-and-privacy-notice`):
 * one for each thing the terms and the privacy notice promise to tell
 * members by email.
 *
 * It is a catalogue of its own, beside `../en.ts`, so that an app which only
 * shows wording does not carry it: only the API imports `@app/i18n/notices`.
 * It is not part of either document, and no fingerprint covers it; what a
 * notice says must still agree with what the documents promise, and its
 * tests hold the two together where they share a number.
 *
 * Every email is plain text and has the same frame: a neutral first line,
 * like the sign-in emails, so that what a locked phone shows says nothing;
 * the paragraphs of its kind; why the member is sent it; and the contact
 * address with the reply time (`email.contact.*` of `../en.ts`). No email
 * holds a link but the address of a document on the public site, and none
 * holds the member's address or anything else about them: every member is
 * sent the same words, and every former member sent a breach notice the
 * same words as each other.
 *
 * Placeholders: `{productName}` as everywhere; `{date}` and `{since}` are
 * dates written out in full ("5 December 2026"); `{documentName}` is
 * `notice.document.*`; `{address}` is the address of a document's page;
 * `{whatChanged}` is the change-log line of the version a change announces;
 * `{closedAccountDays}`, `{emailServiceDays}` and `{pilotEndNoticeDays}`
 * are the periods of `@app/contract` and the documents' stated numbers;
 * `{newName}`, `{companyName}` and `{companyAddress}` are what the operator
 * typed, held to the rules in the API; `{reason}` is `notice.sooner.*`;
 * `{whatHappened}` and `{whatWeAreDoing}` are the operator's own sentences,
 * held to the rules in the API; `{termsAddress}` and `{privacyNoticeAddress}`
 * are the addresses of the two documents' pages; `{rule}` is one of
 * `notice.profile.rule.*`; `{removedProfileDays}` is the period of
 * `@app/contract` a removed profile is kept for.
 *
 * The section "One member's profile" at the end is not sent by
 * `members:notify`: it is the email the operator's profile commands print
 * for the founder to send, from the contact mailbox, to the one member
 * whose profile was hidden, shown again, removed or deleted on request.
 */
export const noticesEn = {
  // ── The frame of every notice ──────────────────────────────────────────
  'notice.opening': 'This is a message to every member, not to you alone.',
  'notice.why':
    'You are sent this because you have a {productName} account, and our terms or privacy notice promise to tell you. We send it to each member separately, so no other member can see your address.',

  // The frame of the one notice that also goes to former members: a breach,
  // sent to every address in a closed-account record still kept (decided
  // by the founder on 2026-12-01).
  'notice.formerMember.opening':
    'This is a message to every member and former member, not to you alone.',
  'notice.formerMember.why':
    'You are sent this because you deleted a {productName} account in the last {closedAccountDays} days, and we still keep a record of it, as our privacy notice says. We send it to each person separately, so nobody else can see your address.',

  // Why a change takes effect sooner than members were promised.
  'notice.sooner.safety': 'It takes effect sooner than usual because it is needed for safety.',
  'notice.sooner.law': 'It takes effect sooner than usual because a law demands it.',
  'notice.sooner.companyFailed':
    'It takes effect sooner than usual because a company we depend on has failed.',
  // Only for the end of the pilot, whose notice is promised "where we can".
  'notice.sooner.pilotCannotContinue':
    "We are giving less than {pilotEndNoticeDays} days' notice because we cannot keep the pilot running that long.",

  // The two documents, as a notice names them.
  'notice.document.terms': 'the terms',
  'notice.document.privacyNotice': 'the privacy notice',

  // Every change and every ending can be left: wherever the Your account
  // page is offered, a suspended member, who cannot sign in, is told they
  // can write instead.
  'notice.leave.before':
    'If you do not agree, you can delete your account from the Your account page before {date}, or write to us and we will delete it.',

  // ── A document changes ─────────────────────────────────────────────────
  // `{whatChanged}` is the line the version's entry gives the page's list
  // "What changed" (packages/i18n/src/documents/versions.ts).
  'notice.documentChange.subject': 'A change to {documentName}',
  'notice.documentChange.what':
    'We are changing {documentName} of {productName}. The new version takes effect on {date}.',
  'notice.documentChange.whatChanged': 'What is changing: {whatChanged}',
  'notice.documentChange.read':
    'The list headed "What changed", at the end of the page, says what is different. You can read the new version at {address}',
  // Only for the terms: keeping an account accepts them. The privacy notice
  // is not agreed to that way.
  'notice.documentChange.termsApply':
    'If you keep your account after that day, the new version applies to you.',

  // ── The name changes ───────────────────────────────────────────────────
  'notice.nameChange.subject': 'We are changing our name',
  'notice.nameChange.what':
    '{productName} is a temporary name. From {date} the service will be called {newName}.',
  'notice.nameChange.nothingElse':
    'Nothing else changes: your account, what you agreed to and who runs the service stay as they are. Emails from us will come under the new name.',

  // ── A company takes over ───────────────────────────────────────────────
  'notice.companyTakeover.subject': 'A company is taking over {productName}',
  'notice.companyTakeover.what':
    'From {date}, {productName} will be run by a company: {companyName}, {companyAddress}. It takes the place of the person who runs it now, on the same terms.',
  'notice.companyTakeover.read':
    'The terms and the privacy notice will name it from that day. The privacy notice says what the company will then hold about you: {address}',
  'notice.companyTakeover.closedRecord':
    'If you delete your account, the record we keep for {closedAccountDays} days afterwards passes to the company too. The person who runs it now stays answerable to you for anything that happened before that day.',
  'notice.companyTakeover.disagree':
    'If you do not want this, you can delete your account from the Your account page before {date}, or write to us and we will delete it.',

  // ── The pilot ends ─────────────────────────────────────────────────────
  'notice.pilotEnding.subject': 'The {productName} pilot is ending',
  'notice.pilotEnding.what':
    'We have decided to end the {productName} pilot. It ends on {date}, and every account is deleted that day.',
  'notice.pilotEnding.kept':
    'The privacy notice says what is kept after an account is deleted and for how long: {address}',
  'notice.pilotEnding.sooner':
    'You can delete your account yourself before then, from the Your account page, or write to us and we will delete it.',

  // ── A restore after which a deletion could not be repeated ─────────────
  'notice.restore.subject': 'We restored a backup copy of our database',
  'notice.restore.what':
    'On {date} we had to restore our database from a backup copy made on {since}. We could not be sure that everything deleted between those two days has been deleted again.',
  'notice.restore.ifYouDeleted':
    'If you deleted your account between those days and can read this, your account is back. You can delete it again from the Your account page, or write to us and we will delete it.',
  'notice.restore.otherwise': 'If you did not, you do not need to do anything.',

  // ── Details have been exposed ──────────────────────────────────────────
  // What the privacy notice promises: what happened, what it may mean for
  // the member, what we are doing about it and what they can do. The
  // paragraph of what it may mean names everything we hold, so that the
  // operator's sentence of what happened can say which of it was affected;
  // it covers a loss or a change as well as a sight.
  'notice.breach.subject': 'Something went wrong with the details we hold',
  'notice.breach.whatHappened.heading': 'What happened',
  'notice.breach.whatHappened': 'On {date} we found that {whatHappened}',
  'notice.breach.whatItMeans.heading': 'What it may mean for you',
  'notice.breach.whatItMeans':
    'What we hold about you is your email address, when you joined and signed in, the versions of what you agreed to and which notices we sent you; your messages, if you wrote to us; and, at our email service, the emails we sent you in the last {emailServiceDays} days. "What happened", above, says which of these were affected. Depending on what happened, someone who should not have seen them may have, or they may have been changed or lost. Someone may now know that you are a member. They could write to you pretending to be us.',
  'notice.breach.whatWeAreDoing.heading': 'What we are doing about it',
  'notice.breach.whatWeAreDoing': '{whatWeAreDoing}',
  'notice.breach.moreToCome':
    'We are still finding out more, and will write again if we learn something that changes this email.',
  'notice.breach.whatYouCanDo.heading': 'What you can do',
  'notice.breach.whatYouCanDo':
    'We do not ask anyone to send us a sign-in code: delete any email that asks for one, and type a code only into a sign-in page you opened yourself. You can delete your account at any time from the Your account page, or write to us and we will delete it. If you have a question, write to us.',
  // The same paragraphs for a former member: what the closed-account record
  // holds, and no account to delete.
  'notice.breach.formerMember.whatItMeans':
    'What we still hold about you is the record of your deleted account: your email address, when you joined and when you deleted it, and the versions of what you agreed to; your messages, if you wrote to us; and, at our email service, the emails we sent you in the last {emailServiceDays} days. "What happened", above, says which of these were affected. Depending on what happened, someone who should not have seen them may have, or they may have been changed or lost. Someone may now know that you were a member. They could write to you pretending to be us.',
  'notice.breach.formerMember.whatYouCanDo':
    'We do not ask anyone to send us a sign-in code: delete any email that asks for one, and type a code only into a sign-in page you opened yourself. Your account is already deleted, and the record of it is deleted {closedAccountDays} days after you deleted it. If you have a question, write to us.',

  // ── A reminder of the rules for profiles, every three months ───────────
  // The three things the reminder says (spec member-profiles, "A reminder of
  // the rules every three months"): that breaking the rules can lead to
  // removal or suspension, that some breaches are offences that must be
  // reported to the authorities, and where the terms and the privacy notice
  // are. Sent only while profiles are on.
  'notice.rulesReminder.subject': 'A reminder of the rules for profiles',
  'notice.rulesReminder.what':
    'Every three months we remind every member of the rules for profiles, which are in the section "Profiles" of our terms. They apply to every profile, yours included if you have one.',
  'notice.rulesReminder.consequences':
    'If a profile breaks these rules, we may hide it or remove it, and we may suspend the account of the member who wrote it.',
  'notice.rulesReminder.offences':
    'Some breaches are also offences under the law, and where the law requires it we must report them to the authorities.',
  'notice.rulesReminder.where':
    'You can read the terms at {termsAddress} and the privacy notice, which says what we do with a profile, at {privacyNoticeAddress}',

  // ── One member's profile ───────────────────────────────────────────────
  // What the operator's profile commands print for the founder to send to
  // the one member concerned (decision 9 and the review of task 4.2). The
  // first line says nothing on a locked phone. None repeats what the
  // profile said.
  'notice.profile.opening': 'This is a message about your {productName} account.',

  // Not part of an email: the line the commands print to the operator above
  // the member's email address, when they were given the profile's address
  // and print the account's address to send to (the security review of
  // task 2.7).
  'notice.profile.operator.doNotPaste':
    "Do not paste this output anywhere; it holds a member's email address.",

  // The rules of the terms' section "Profiles", one for each reason a
  // profile may be removed, in the terms' order and worded as the terms
  // word them (packages/i18n/test holds the two together). A court's or an
  // authority's order has its own sentences below.
  'notice.profile.rule.aboutSomeoneElse':
    'write only about yourself, under a name you are known by',
  'notice.profile.rule.presentsAsSomeoneElse': 'do not pretend to be someone else',
  'notice.profile.rule.falseOrMisleading':
    'do not write anything you know to be false or misleading, including about where you worked or when you left',
  'notice.profile.rule.accusesOrInsults': 'do not accuse or insult a person or an organisation',
  'notice.profile.rule.contactDetailsLinkOrAnotherPerson':
    'do not add a phone number, an email or postal address, a link, or anything about another person',
  'notice.profile.rule.formerEmployerAgreement':
    'do not write anything an agreement with a former employer asks you to keep private',
  'notice.profile.rule.abusiveThreateningOrUnlawful':
    'do not write anything abusive, threatening or unlawful',
  'notice.profile.rule.prohibitedContent':
    "do not write anything that belongs to someone else or infringes their rights, is obscene, harms a child, promotes hatred or violence against any group, threatens India's unity, security or public order, or contains harmful code",

  // Hidden at once while a report is looked into. Nothing is decided yet,
  // so neither email says the profile broke a rule. The first names the
  // rule the report is about; the second names none, for a report that
  // has not been read closely yet or whose subject should not be repeated.
  'notice.profile.hidden.subject': 'We have hidden your profile for now',
  'notice.profile.hidden.rule':
    'We have hidden your profile from the other members while we look into a report that it may break this rule of our terms for profiles: "{rule}". We have not decided anything yet, and nothing has been deleted.',
  'notice.profile.hidden.order':
    'We have hidden your profile from the other members because a court or an authority has asked us to. Nothing has been deleted.',
  'notice.profile.hidden.underReview':
    'We have hidden your profile from the other members while we look into a report about it. We have not decided anything yet, and nothing has been deleted.',
  'notice.profile.hidden.next':
    'You can still see your profile on the Your profile page, and change or delete it. A new profile you make meanwhile is hidden too. We will write to you again once we have decided. If you want to tell us anything about it, reply to this email.',

  // Shown again, as it was.
  'notice.profile.shown.subject': 'Your profile is shown again',
  'notice.profile.shown.what':
    'We have finished looking into the report about your profile, and it is shown to the other members again, as it was.',

  // Removed for breaking a rule of the terms, or on an order.
  'notice.profile.removed.subject': 'We have removed your profile',
  'notice.profile.removed.rule':
    'We have removed your profile because it broke this rule of our terms for profiles: "{rule}".',
  'notice.profile.removed.order':
    'We have removed your profile because a court or an authority ordered us to.',
  'notice.profile.removed.kept':
    'Your account stays, and you can make a new profile that keeps to the terms. We keep a copy of the removed profile for {removedProfileDays} days, which only we can read, and then delete it, unless a court or an authority lawfully asks us to keep it longer.',
  // Disagreeing with a decision is a complaint, which the terms say how to make.
  'notice.profile.removed.disagree':
    'If you think we are wrong, reply to this email and say why. We treat it as a complaint about our decision, as our terms say, and look at it again.',

  // Deleted because the member asked: no copy is kept.
  'notice.profile.deleted.subject': 'Your profile is deleted',
  'notice.profile.deleted.what':
    'As you asked, we have deleted your profile and your agreement to show it. We kept no copy. Your account stays, and you can make a new profile later.',
  'notice.profile.deleted.backups':
    'Our backup copies keep it for about a week longer, and then it is gone from them too.',
} as const;

/** One entry of the notices' catalogue. */
export type NoticeMessageKey = keyof typeof noticesEn;
