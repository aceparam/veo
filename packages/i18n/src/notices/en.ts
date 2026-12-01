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
 * sent the same words.
 *
 * Placeholders: `{productName}` as everywhere; `{date}` and `{since}` are
 * dates written out in full ("5 December 2026"); `{documentName}` is
 * `notice.document.*`; `{address}` is the address of a document's page;
 * `{newName}`, `{companyName}` and `{companyAddress}` are what the operator
 * typed, held to the rules in the API; `{reason}` is `notice.sooner.*`;
 * `{whatHappened}` and `{whatWeAreDoing}` are the operator's own sentences,
 * held to the rules in the API.
 */
export const noticesEn = {
  // ── The frame of every notice ──────────────────────────────────────────
  'notice.opening': 'This is a message to every member. It is not about anything you did.',
  'notice.why':
    'You are sent this because you have a {productName} account, and our terms or privacy notice promise to tell you. We send it to each member separately: nobody else can see your address.',

  // Why a change takes effect sooner than members were promised.
  'notice.sooner.safety': 'It takes effect sooner than usual because it is needed for safety.',
  'notice.sooner.law': 'It takes effect sooner than usual because a law demands it.',
  'notice.sooner.companyFailed':
    'It takes effect sooner than usual because a company we depend on has failed.',

  // The two documents, as a notice names them.
  'notice.document.terms': 'the terms',
  'notice.document.privacyNotice': 'the privacy notice',

  // ── A document changes ─────────────────────────────────────────────────
  'notice.documentChange.subject': 'A change to {documentName}',
  'notice.documentChange.what':
    'We are changing {documentName} of {productName}. The new version takes effect on {date}.',
  'notice.documentChange.read':
    'The list headed "What changed", at the end of the page, says what is different. You can read the new version at {address}',
  'notice.documentChange.disagree':
    'If you do not agree, you can delete your account from the account screen before {date}. If you keep your account after that day, the new version applies to you.',

  // ── The name changes ───────────────────────────────────────────────────
  'notice.nameChange.subject': 'We are changing our name',
  'notice.nameChange.what':
    '{productName} is a temporary name. From {date} the service will be called {newName}.',
  'notice.nameChange.nothingElse':
    'Nothing else changes: your account, what you agreed to and who runs the service stay as they are. Emails from us will come under the new name.',

  // ── The email service changes ──────────────────────────────────────────
  'notice.emailServiceChange.subject': 'A change to who delivers our emails',
  'notice.emailServiceChange.what':
    'We are moving to another company to deliver our emails. The privacy notice changes on {date} to name it, say where it is and what it keeps.',
  'notice.emailServiceChange.read': 'You can read the new privacy notice at {address}',

  // ── A retention period changes ─────────────────────────────────────────
  'notice.retentionChange.subject': 'A change to how long we keep your details',
  'notice.retentionChange.what':
    'We are changing how long we keep some of your details. The privacy notice changes on {date} and says what is kept and for how long.',
  'notice.retentionChange.read': 'You can read the new privacy notice at {address}',

  // ── A company takes over ───────────────────────────────────────────────
  'notice.companyTakeover.subject': 'A company is taking over {productName}',
  'notice.companyTakeover.what':
    'From {date}, {productName} will be run by a company: {companyName}, {companyAddress}. It takes the place of the person who runs it now, on the same terms.',
  'notice.companyTakeover.read':
    'The terms and the privacy notice will name it from that day. The privacy notice says what the company will then hold about you: {address}',
  'notice.companyTakeover.disagree':
    'If you do not want this, you can delete your account from the account screen before {date}.',

  // ── The pilot ends ─────────────────────────────────────────────────────
  'notice.pilotEnding.subject': 'The {productName} pilot is ending',
  'notice.pilotEnding.what':
    'We have decided to end the {productName} pilot. It ends on {date}, and every account is deleted that day.',
  'notice.pilotEnding.kept':
    'The privacy notice says what is kept after an account is deleted and for how long: {address}',
  'notice.pilotEnding.sooner':
    'You can delete your account yourself before then, from the account screen.',

  // ── A restore after which a deletion could not be repeated ─────────────
  'notice.restore.subject': 'We restored a backup copy of our database',
  'notice.restore.what':
    'On {date} we had to restore our database from a backup copy made on {since}. We could not be sure that everything deleted between those two days has been deleted again.',
  'notice.restore.ifYouDeleted':
    'If you deleted your account between those days and can read this, your account is back. You can delete it again from the account screen, or write to us and we will.',
  'notice.restore.otherwise': 'If you did not, nothing has changed for you.',

  // ── Details have been exposed ──────────────────────────────────────────
  // What the privacy notice promises: what happened, what it may mean for
  // the member, what we are doing about it and what they can do.
  'notice.breach.subject': 'Something went wrong with the details we hold',
  'notice.breach.whatHappened.heading': 'What happened',
  'notice.breach.whatHappened': 'On {date} we found that {whatHappened}',
  'notice.breach.whatItMeans.heading': 'What it may mean for you',
  'notice.breach.whatItMeans':
    'We hold your email address, when you joined and signed in, and the versions of what you agreed to. Someone who should not have seen them may have. They could write to you pretending to be us.',
  'notice.breach.whatWeAreDoing.heading': 'What we are doing about it',
  'notice.breach.whatWeAreDoing': '{whatWeAreDoing}',
  'notice.breach.whatYouCanDo.heading': 'What you can do',
  'notice.breach.whatYouCanDo':
    'We never ask for your sign-in code: delete any email that does, and never type a code you did not ask for. You can delete your account at any time from the account screen. If you have a question, write to us.',
} as const;

/** One entry of the notices' catalogue. */
export type NoticeMessageKey = keyof typeof noticesEn;
