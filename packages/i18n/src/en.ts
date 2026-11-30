/**
 * English wording, the first locale and the fallback for every other one.
 *
 * Keys are grouped by surface and screen. A `{name}` placeholder is replaced
 * when the message is looked up; `{productName}` is always available.
 *
 * `product.name` is the product's display name where a build supplies no
 * other, and it is written here once and nowhere else in the code. It is a
 * codename. A deployment runs under another name, which is never written in
 * this repository: its build is given the setting PRODUCT_NAME, and each
 * surface creates its lookup with that name (`createTranslator`, and
 * `product-name.ts` for what such a name may be).
 *
 * A name is also the name emails are sent under, written before the sending
 * address. For that it may hold only unaccented letters and digits, in words
 * joined by single spaces or single hyphens: the API's real email sender
 * refuses any other name, and its tests hold this entry to that too.
 */
export const en = {
  'product.name': 'Veo',

  // Member app: home screen of a signed-in person, shown until member features exist.
  'member.home.title': '{productName}',
  'member.home.body': 'We are getting {productName} ready. Please check back soon.',
  'member.home.signedInAs': 'You are signed in as {email}.',
  'member.home.account': 'Your account',

  // Member app: start-up, while the app reads its configuration.
  'member.loading.label': 'Loading. Please wait.',

  // Member app: the service cannot be reached (no network, timeout, or a failure on our side).
  'member.cannotConnect.title': 'Cannot connect',
  'member.cannotConnect.body':
    'We could not reach {productName}. Check your internet connection and try again.',
  'member.cannotConnect.retry': 'Try again',

  // Member app, Android and iOS only: the installed version is no longer supported.
  'member.updateRequired.title': 'Update required',
  'member.updateRequired.body':
    'This version of {productName} is no longer supported. Update the app to keep using it.',
  'member.updateRequired.action.android': 'Update on Google Play',
  'member.updateRequired.action.ios': 'Update on the App Store',

  // Member app: used on more than one screen.

  // The field for an email address. The advice is shown beside the field
  // wherever an address is asked for.
  'member.email.label': 'Email address',
  'member.email.advice':
    'Use your personal email address, not one from an employer. An employer can read a work mailbox and may close it.',
  'member.email.invalid': 'Enter an email address, for example name@example.com.',

  // How to reach us. Shown on the sign-in screen; the short notice and the
  // account screen have their own sentences with the same address.
  // The address and the number of days come from configuration.
  'member.contact.address': 'Need help? Write to us at {contactAddress}.',
  'member.contact.replyTime.one': 'We reply within 1 working day.',
  'member.contact.replyTime.many': 'We reply within {days} working days.',

  // Links to the documents, whose addresses come from the API.
  'member.documents.terms': 'Read the terms',
  'member.documents.privacyNotice': 'Read the full privacy notice',

  // While a form is being sent, announced to screen readers.
  'member.form.sending': 'Sending. Please wait.',

  // Answers that can follow any form. The wait is given in whole minutes. When
  // the service cannot be reached, a form says `member.cannotConnect.body`.
  'member.error.tooManyRequests.one':
    'You have tried too many times. Please wait 1 minute and try again.',
  'member.error.tooManyRequests.many':
    'You have tried too many times. Please wait {minutes} minutes and try again.',
  'member.error.tooManyRequests.later':
    'You have tried too many times. Please wait a while and try again.',
  'member.error.unexpected': 'Something went wrong. Please try again.',

  // Member app: the invitation screen. On the web it opens from the invitation
  // link; on Android and iOS the person pastes the code.
  'member.invitation.title': 'Join {productName}',
  'member.invitation.body':
    'You need an invitation to join {productName}. Paste the code from your invitation below.',
  'member.invitation.codeLabel': 'Invitation code',
  'member.invitation.codeMissing': 'Enter the code from your invitation.',
  'member.invitation.submit': 'Continue',
  'member.invitation.checking': 'Checking your invitation. Please wait.',
  // One message for an invitation that is used, expired, revoked or unknown.
  'member.invitation.notValid.title': 'This invitation is no longer valid',
  'member.invitation.notValid.body':
    'You cannot use this invitation to join. If you already have an account, you can sign in.',
  'member.invitation.signIn': 'Sign in',

  // Member app: the sign-up screen, reached with a valid invitation.
  'member.signUp.title': 'Create your account',
  'member.signUp.intro':
    'Your invitation is valid. To create your account we only need your email address.',
  // The short notice. It is information for the person; they are not asked to accept it.
  //
  // The notice and the labels of the three boxes below are what a person is
  // shown and agrees to, and the versions recorded with their agreement stand
  // for these exact words. Changing any of them means raising the document
  // versions in the API's settings; `test/agreed-wording.test.ts` holds the
  // words and fails until that has been thought about.
  //
  // "the Your account page" in `withdraw` is the title of the account screen,
  // `member.account.title`. A test keeps the two the same.
  'member.signUp.notice.title': 'What we do with your details',
  'member.signUp.notice.collected':
    'We keep your email address and a record of what you agree to on this page. We also keep the times you sign in and last used {productName}, whether you used the website or the app, and changes to your account, such as closing it.',
  'member.signUp.notice.use':
    'We use your email address to send you sign-in codes and essential messages about your account. We use the other records to keep you signed in, to keep your account safe and to show what you agreed to. To stop misuse, we count sign-in attempts for up to a day, using a coded form of your email address and internet address.',
  // Who delivers the emails, where, and for how long it keeps them: the fact
  // an invited person would least expect. The country's name is the entry
  // `country.*` for the contract's EMAIL_SERVICE_COUNTRY and the number is
  // its EMAIL_SERVICE_RETENTION_DAYS; neither is written here.
  'member.signUp.notice.delivery':
    'A company in {emailCountry} delivers our emails and keeps each one for up to {emailDays} days.',
  'member.signUp.notice.withdraw':
    'You can change your mind at any time. Delete your account from the Your account page, or write to us. After that we keep a small record for up to {days} days and then delete it. The delete page says what it holds.',
  'member.signUp.notice.contact': 'Our address for questions is {contactAddress}.',
  'member.signUp.notice.complain':
    'To complain about how we handle your details, write to us at that address. The full privacy notice explains what else you can do.',
  // The three boxes. None is ticked in advance.
  'member.signUp.age.label': 'I am 18 years old or older.',
  'member.signUp.age.missing': 'Tick this box to confirm that you are 18 or older.',
  'member.signUp.emailUse.label':
    'I agree that {productName} may use my email address to create my account, to sign me in and to send me essential messages about my account.',
  'member.signUp.emailUse.missing':
    'Tick this box to agree to the use of your email address. We cannot create your account without it.',
  'member.signUp.terms.label': 'I accept the terms.',
  'member.signUp.terms.missing': 'Tick this box to accept the terms.',
  'member.signUp.submit': 'Send me a code',
  // The terms or the privacy notice changed while the screen was open.
  'member.signUp.outOfDate':
    'The terms or the privacy notice have changed since you opened this page. Please read them again, tick the boxes and try once more.',
  // The service has not said which documents are current, so sign-up cannot be offered.
  'member.signUp.unavailable': 'We cannot create accounts at the moment. Please try again later.',
  'member.signUp.signIn': 'I already have an account',

  // Member app: the sign-in screen, shown to anyone who is not signed in.
  'member.signIn.title': 'Sign in to {productName}',
  'member.signIn.intro': 'Enter your email address and we will send you a code to sign in.',
  'member.signIn.submit': 'Send me a code',
  // Shown when a session ended while the person was using the app.
  'member.signIn.again': 'You have been signed out. Please sign in again.',
  'member.signIn.invitationNote': 'New here? You need an invitation to join.',
  'member.signIn.invitation': 'I have an invitation',

  // Member app: entering the code that was sent by email. The screen is the
  // same whether or not the address can sign in, so it never says outright
  // that an email was sent.
  'member.code.title': 'Enter your code',
  'member.code.body':
    'Check your email. If {email} can sign in to {productName}, we have sent it a six-digit code.',
  'member.code.validity': 'The code works for {minutes} minutes.',
  'member.code.label': 'Six-digit code',
  'member.code.invalid': 'Enter the six digits from the email.',
  'member.code.submit': 'Continue',
  // One message for a code that is wrong, expired, used or replaced.
  'member.code.notAccepted':
    'That code did not work. Check it and try again, or ask for a new code.',
  // Said by the app itself when the time above has passed.
  'member.code.expired': 'This code has expired. Ask for a new code.',
  'member.code.sendAgain': 'Send a new code',
  'member.code.sentAgain':
    'If this address can sign in, a new code is on its way. Any earlier code no longer works.',
  'member.code.noEmail':
    'No email? Look in your spam folder and check the address. You need an invitation before you can create an account.',
  'member.code.changeEmail': 'Use a different email address',

  // Member app: the account screen.
  'member.account.title': 'Your account',
  'member.account.email': 'Email address',
  'member.account.joined': 'Joined on {date}',
  'member.account.agreements.title': 'What you agreed to',
  'member.account.agreements.age18OrOver': 'You declared that you are 18 years old or older.',
  'member.account.agreements.emailUse':
    'You agreed that {productName} may use your email address to create your account, to sign you in and to send you essential messages about your account.',
  'member.account.agreements.terms': 'You accepted the terms.',
  'member.account.agreements.when': 'On {date}. Version {version}.',
  // How a signed-in person reaches us, and asks for a copy of what we hold.
  'member.account.contact':
    'To get a copy of what we hold about you, or to ask a question, write to us at {contactAddress}.',
  'member.account.signOut': 'Sign out',
  'member.account.delete': 'Delete your account',
  'member.account.home': 'Back to home',

  // Member app: deleting the account. The first screen explains before any
  // code is requested; the second asks for the code.
  'member.deleteAccount.title': 'Delete your account',
  'member.deleteAccount.removed':
    'If you delete your account, we remove it straight away. You are signed out on every phone and computer, and your email address can no longer be used to sign in.',
  'member.deleteAccount.kept':
    'We keep one record for {days} days and then delete it too. It holds your email address, the date you joined, the date you deleted your account, and what you agreed to when you joined.',
  // Both reasons, in this order: what the record is evidence of, then the
  // rule that may apply, and that it is not yet certain that it does. Whether
  // the rule applies to us is a question for a lawyer; reword when it is
  // answered. "It" is the record of `kept`, so this is shown straight after
  // that entry.
  'member.deleteAccount.why':
    'We keep it for two reasons. First, it lets us show what you agreed to if a question comes up later. Second, Indian rules for online services can require registration details to be kept for this long after an account is closed. We are not yet sure that rule applies to us, so we keep the record to be safe. It cannot be seen in {productName} and cannot be used to sign in.',
  // What deleting an account cannot remove at once: copies outside our own
  // database. Shown after the reasons, which are about the record above and
  // not about these. The email service's number comes from the contract,
  // where it is changed together with the service.
  'member.deleteAccount.copies':
    'Backup copies of our database are overwritten within about a week, and the company that delivers our emails keeps its record of emails sent to you for up to {emailDays} days.',
  'member.deleteAccount.cannotUndo':
    'This cannot be undone. To come back you would need a new invitation, and you would start again with a new account.',
  'member.deleteAccount.confirmation': 'To confirm, we will send a code to {email}.',
  'member.deleteAccount.sendCode': 'Send me a code',
  'member.deleteAccount.cancel': 'Keep my account',
  'member.deleteAccount.code.title': 'Confirm deleting your account',
  'member.deleteAccount.code.body':
    'We have sent a six-digit code to {email}. Enter it here to delete your account.',
  'member.deleteAccount.code.sentAgain':
    'A new code is on its way. Any earlier code no longer works.',
  'member.deleteAccount.code.submit': 'Delete my account',
  'member.deleteAccount.done.title': 'Your account has been deleted',
  'member.deleteAccount.done.body':
    'You have been signed out everywhere. The one record we keep will be deleted after {days} days.',
  'member.deleteAccount.done.action': 'Go to the sign-in page',

  // Emails. Subjects are neutral: they never contain the code, the product
  // name or what the product is for, because a subject can be read on a locked
  // phone. Each body is plain text, one entry per paragraph, with no tracking
  // image and no link other than to the product.
  //
  // A locked phone and the email service's own list of sent emails also show
  // how a message starts: about 50 to 140 characters of it. So a body is
  // sent in this order: `opening`, `validity`, `neverShare`, and only then
  // `code`. The three entries before the code are neutral in the same way as
  // a subject, take no `{productName}`, and together are longer than 150
  // characters. Tests hold them to that; keep it in mind when rewording one.

  // The email carrying a code to sign in or to finish creating an account.
  'email.signIn.subject': 'Your sign-in code',
  'email.signIn.opening': 'Here is the code you asked for.',
  'email.signIn.validity': 'It works for {minutes} minutes and can be used once.',
  'email.signIn.neverShare':
    'Do not give this code to anyone, not even to someone who says they are from us. We will never ask you for it.',
  'email.signIn.code': 'Your code for signing in to {productName} is {code}',
  'email.signIn.notRequested':
    'If you did not ask for this code, you can ignore this email. Nobody can sign in without the code.',

  // The email carrying a code to confirm deleting an account.
  'email.deleteAccount.subject': 'Your confirmation code',
  'email.deleteAccount.opening': 'Here is the code you asked for.',
  'email.deleteAccount.validity': 'It works for {minutes} minutes and can be used once.',
  'email.deleteAccount.neverShare':
    'Do not give this code to anyone, not even to someone who says they are from us. We will never ask you for it.',
  'email.deleteAccount.code': 'Your code for deleting your {productName} account is {code}',
  'email.deleteAccount.notRequested':
    'If you did not ask to delete your account, do not use this code, and write to us at the address below. Your account stays as it is.',

  // The end of every email: how to reach us.
  'email.contact.address': 'Questions? Write to us at {contactAddress}.',
  'email.contact.replyTime.one': 'We reply within 1 working day.',
  'email.contact.replyTime.many': 'We reply within {days} working days.',

  // Public site: landing page.
  'site.landing.title': '{productName}',
  'site.landing.metaDescription':
    '{productName} is a community for people around a voluntary exit, starting in India.',
  'site.landing.heading': '{productName}',
  'site.landing.description':
    '{productName} is a community for people around a voluntary exit, starting in India.',
  'site.landing.audience':
    'It is for people who are considering a voluntary exit, going through one, or have completed one.',
  'site.landing.status': 'We are getting {productName} ready. Please check back soon.',

  // Public site: a path the site does not serve.
  'site.notFound.title': 'Page not found',
  'site.notFound.heading': 'Page not found',
  'site.notFound.body': 'We could not find the page you were looking for.',
  'site.notFound.homeLink': 'Go to the {productName} home page',

  // Countries, by the two-letter code a fact or the contract gives. Written so
  // that "a company in {country}" reads properly.
  'country.IN': 'India',
  'country.US': 'the United States',

  // ── Public site: the privacy notice ──────────────────────────────────────
  //
  // The notice is rendered by `@app/i18n/documents`, which decides the order
  // of the sections and fills every placeholder. Three rules, each held by a
  // test:
  //
  // - No digit is written here. Every number is a constant of the contract, a
  //   fact of `@app/i18n/facts`, a number of `documents/stated-numbers.ts` or
  //   a setting of the build.
  // - What the sign-up screen and the delete screen already say is not
  //   written again: the notice renders those entries themselves.
  // - Changing an entry changes what people are told, so the notice's
  //   version is raised with it (`documents/versions.ts`; a test says so).
  //
  // "about a day" is said of what the contract keeps for 24 hours, because a
  // purge every six hours can leave a record a little longer; "about a week"
  // of backup copies kept seven days. The renderer refuses to say either
  // when the number behind it changes.
  'site.privacy.title': 'Privacy notice',

  'site.privacy.inShort.heading': 'In short',
  'site.privacy.inShort.who':
    '{productName} is a small pilot run by one person, {responsibleName}.',
  'site.privacy.inShort.email': 'The only thing we ask you for is your email address.',
  'site.privacy.inShort.delivery': 'A company in {emailCountry} delivers our emails.',
  'site.privacy.inShort.delete': 'You can delete your account in the app at any time.',
  'site.privacy.inShort.contact': 'To ask a question or to complain, write to {contactAddress}.',

  'site.privacy.whoIsResponsible.heading': 'Who is responsible',
  'site.privacy.whoIsResponsible.who':
    '{productName} is a small pilot run by one person, {responsibleName}, in {responsibleCity}, India. There is no company behind it yet. Where this notice says "we", it means {responsibleName}, who decides what is kept and why and is answerable to you for it.',
  // Followed by how soon we reply, in the words of `member.contact.replyTime`.
  'site.privacy.whoIsResponsible.contact':
    'To ask a question, use any of your choices below or complain, write to {contactAddress}.',
  'site.privacy.whoIsResponsible.postal':
    'If you need a postal address to send a formal notice, write and ask for one.',
  'site.privacy.whoIsResponsible.company':
    'If a company is set up to run {productName}, we will tell you by email at least {handoverNoticeDays} days before it takes over.',

  // What we keep: rendered from the inventory of `@app/i18n/facts`. Each
  // place, item, purpose and outcome below is the wording for the identifier
  // of the same name there, and an item's placeholders are the names of its
  // periods. A new identifier without an entry here does not compile.
  'site.privacy.whatWeKeep.heading': 'What we keep, why and for how long',
  'site.privacy.whatWeKeep.intro':
    'This is everything that holds something about you, by where it is kept.',
  // After what an item holds: its purposes, joined by the separator.
  'site.privacy.whatWeKeep.why': 'Why: {purposes}.',
  'site.privacy.whatWeKeep.whileAccountExists': 'Kept for as long as you have an account.',
  'site.privacy.whatWeKeep.notKept':
    "We do not ask for your name, phone number, date of birth or location, and there are no passwords. We keep nothing that identifies your phone or computer. Our own records do not hold your internet address itself; our hosting company's network records do.",
  // Between the parts of a list written in one sentence.
  'site.privacy.listSeparator': '; ',

  'site.privacy.place.database': 'In our database',
  'site.privacy.place.databaseBackups': 'In backup copies of the database',
  'site.privacy.place.databaseLog': "In the database's own log",
  'site.privacy.place.serverLogs': "In our server's log",
  'site.privacy.place.hostNetworkRecords': "In our hosting company's network records",
  'site.privacy.place.emailCompany': 'At our email service',
  'site.privacy.place.contactMailbox': 'In our contact mailbox',
  'site.privacy.place.memberBrowser': 'In your own browser',

  'site.privacy.purpose.sendSignInCodes': 'to send you sign-in codes',
  'site.privacy.purpose.essentialAccountMessages':
    'to send you essential messages about your account',
  'site.privacy.purpose.keepYouSignedIn': 'to keep you signed in',
  'site.privacy.purpose.keepAccountSafe': 'to keep your account safe',
  'site.privacy.purpose.showWhatYouAgreedTo': 'to show what you agreed to',
  'site.privacy.purpose.inviteOnlyJoining': 'so that only invited people can join',
  'site.privacy.purpose.stopMisuse': 'to stop misuse',
  'site.privacy.purpose.ruleThatMayApply': 'because a rule may apply that asks for it',
  'site.privacy.purpose.deliverEmails': 'to deliver our emails',
  'site.privacy.purpose.avoidSendingToFailedAddresses':
    'so that the email service does not write again to an address that failed',
  'site.privacy.purpose.recoverFromFailure': 'to recover from a failure',
  'site.privacy.purpose.findFaults': 'to find faults',
  'site.privacy.purpose.hostsOwnOperation': 'the hosting company keeps it to run its own service',
  'site.privacy.purpose.answerYou': 'to answer you',

  // Each item: its name, as it reads inside a sentence, and what it holds
  // with how long it is kept. Where a place holds one item only, the place's
  // name is shown and the item's is not.
  'site.privacy.item.account.name': 'your account',
  'site.privacy.item.account.holds':
    'Your email address, an account number, the date you joined and whether the account is suspended.',
  'site.privacy.item.agreements.name': 'what you agreed to',
  'site.privacy.item.agreements.holds':
    'Each box you ticked when you joined, the version you were shown and the time.',
  'site.privacy.item.sessions.name': 'your sign-ins',
  'site.privacy.item.sessions.holds':
    'For each phone or browser you sign in on: a coded form of its sign-in secret, whether it is the website or the app, and when the sign-in began, was last used and ends. A sign-in ends after {idleDays} days without use, or {maxDays} days after it began, and we delete its record {endedDays} days later.',
  'site.privacy.item.pendingCodes.name': 'codes not yet used',
  'site.privacy.item.pendingCodes.holds':
    'Your email address, a coded form of the code, what the code is for, when it was asked for and stops working, and the number of wrong tries. While you are joining, also your invitation and the versions you agreed to. A code works for {codeMinutes} minutes. We delete it when it is used, or else within about a day.',
  'site.privacy.item.invitations.name': 'the invitation you used',
  'site.privacy.item.invitations.holds':
    'A coded form of its code, a short label of ours, its dates and the account it created. It can be used for {usableDays} days, and we delete it {keptDays} days after it is used or runs out.',
  'site.privacy.item.limitCounts.name': 'counts of sign-in attempts',
  'site.privacy.item.limitCounts.holds':
    'A coded form of an email address or an internet address, the hour the count began and the count. Deleted within about a day.',
  'site.privacy.item.accountEvents.name': 'the record of what happened to your account',
  'site.privacy.item.accountEvents.holds':
    'Your account number, what happened and when: created, signed in, suspended, restored, signed out everywhere, deleted. Each line is kept for {eventDays} days.',
  'site.privacy.item.closedAccountRecord.name': 'the record of a deleted account',
  'site.privacy.item.closedAccountRecord.holds':
    'Written when you delete your account and kept for {closedDays} days. The section on deleting your account says what it holds and why.',
  'site.privacy.item.sentEmails.name': 'the emails we sent you',
  'site.privacy.item.sentEmails.holds':
    'Your email address, the subject, the text with its code, and the time. Kept for up to {emailDays} days.',
  'site.privacy.item.doNotSendList.name': 'the do-not-send list',
  'site.privacy.item.doNotSendList.holds':
    'Your email address, if an email to you could not be delivered or was marked as spam. Kept {listed}.',
  'site.privacy.item.databaseBackups.name': 'backup copies',
  'site.privacy.item.databaseBackups.holds':
    'Everything in the database, copied every day. Each copy is overwritten within about a week.',
  'site.privacy.item.serverLogs.name': "our server's log",
  'site.privacy.item.serverLogs.holds':
    'The time, route and result of each request, and the names of failures, with no email address and no internet address of a visitor. The same log holds the internet address of anyone who tries to log in to the server itself. Kept for up to {logDays} days.',
  'site.privacy.item.databaseLog.name': "the database's own log",
  'site.privacy.item.databaseLog.holds':
    'Error lines, which can show a stored value such as an email address, and statements with the time they took. Kept {databaseLogKept}.',
  'site.privacy.item.hostNetworkRecords.name': "the hosting company's network records",
  'site.privacy.item.hostNetworkRecords.holds':
    'The internet address of each connection to our server. Kept {networkRecordsKept}.',
  'site.privacy.item.contactMessages.name': 'what you wrote to us',
  'site.privacy.item.contactMessages.holds':
    'Your email address, your name, your message, and the name and email address of anyone you name to act for you. Deleted {threadDays} days after the matter is closed.',
  'site.privacy.item.sessionCookie.name': 'the sign-in cookie',
  'site.privacy.item.sessionCookie.holds':
    'It holds the secret that keeps you signed in, and stops working when you sign out, after {idleDays} days without use, or {maxDays} days after you signed in.',

  // A length of time that an item's entry takes as a phrase, not a number.
  'site.privacy.period.days.one': 'for one day',
  'site.privacy.period.days.many': 'for {amount} days',
  'site.privacy.period.hours.one': 'for one hour',
  'site.privacy.period.hours.many': 'for {amount} hours',
  'site.privacy.period.minutes.one': 'for one minute',
  'site.privacy.period.minutes.many': 'for {amount} minutes',
  'site.privacy.period.workingDays.one': 'for one working day',
  'site.privacy.period.workingDays.many': 'for {amount} working days',
  'site.privacy.period.until.weRemoveIt': 'until we remove it',
  'site.privacy.period.until.never': 'for good',
  // Where a fact is not known yet. Square brackets mark what is not real: a
  // notice that shows one of these cannot be published.
  'site.privacy.toConfirm.period': '[for a time to be confirmed]',
  'site.privacy.toConfirm.company': '[company to be confirmed]',
  'site.privacy.toConfirm.country': '[country to be confirmed]',
  'site.privacy.toConfirm.place': '[place to be confirmed]',
  // A place: a city with its country, or the country alone.
  'site.privacy.placeName.cityAndCountry': '{city}, {country}',

  'site.privacy.notAMember.heading': 'If you are not a member',
  'site.privacy.notAMember.counts':
    'We may hold something about you for a short time even if you are not a member. Whenever anyone types an email address into the sign-in page, we count it, so that nobody can flood an address with codes or guess a code by trying again and again. We do not store the address for this. We store a coded form of it, and of the internet address the request came from, made with a key that changes every day. The coded form cannot be turned back into the address, but someone with our key could check a guess against it, so we treat it as personal data and delete it within about a day. We send nothing to an address that has no account and no invitation.',
  'site.privacy.notAMember.joining':
    'If you start to join with an invitation and do not finish, we hold your email address and the boxes you ticked for about a day, and our email service keeps the email we sent you for up to {emailDays} days.',
  'site.privacy.notAMember.writing':
    'If you write to {contactAddress}, we keep your message for up to {threadDays} days after the matter is closed.',

  'site.privacy.whereItIsKept.heading': 'Where it is kept and which companies are involved',
  'site.privacy.whereItIsKept.host':
    'Our database and our server are run by {hostName}, a company in {hostCountry}, at its site in {hostPlace}.',
  // One of the next two, by whether the host has confirmed in writing that
  // everything stays in that region.
  'site.privacy.whereItIsKept.hostAllStaysThere': 'Its backup copies are kept there too.',
  'site.privacy.whereItIsKept.hostMayKeepElsewhere':
    'It has not confirmed that its backup copies stay there, so they may be kept in another country.',
  'site.privacy.whereItIsKept.email':
    "Our emails are delivered by {emailCompany}, a company in {emailCountry}. Each time we email you, it receives your email address and the text of the email, which includes your code. It keeps both for up to {emailDays} days in {emailPlace}, and uses other companies there to run its service. We cannot shorten that period or delete one person's emails ourselves; we can ask it to.",
  'site.privacy.whereItIsKept.emailUse':
    'Under its terms it may use your details only to deliver our emails.',
  'site.privacy.whereItIsKept.emailTracking':
    'We have switched tracking off: nothing tells it or us whether you opened an email.',
  'site.privacy.whereItIsKept.emailDoNotSend':
    'If an email to you cannot be delivered or is marked as spam, it keeps your address on a do-not-send list {listed}.',
  'site.privacy.whereItIsKept.emailMove':
    'If we move to another email service, we will change this notice and tell you first.',
  'site.privacy.whereItIsKept.dns':
    '{dnsCompany} looks after our domain name. Connections to {productName} do not pass through it, and it holds nothing about members.',
  'site.privacy.whereItIsKept.codeHost':
    'Our code is kept at {codeHost}. Nothing about members goes there.',
  'site.privacy.whereItIsKept.mailbox':
    'Messages sent to {contactAddress} are kept by {mailboxProvider}, a company in {mailboxCountry}, in {mailboxPlace}.',
  'site.privacy.whereItIsKept.yourProvider':
    'Whoever provides your own email can read what we send you.',

  'site.privacy.whoCanSee.heading': 'Who can see it',
  'site.privacy.whoCanSee.who':
    "One person can see your details: {responsibleName}. Nobody else works on {productName}. {responsibleName} does not look at members' details as a matter of course, but can when it is needed to run the service or answer you.",
  'site.privacy.whoCanSee.what':
    "That means your email address and account records in our database, and, in our email service's own records, a list of the emails we sent in the last {emailDays} days, with the address each went to and its text. That list shows who was sent a code and when, so it works as a list of members and of when each asked to sign in. We open it only to fix a delivery problem.",
  'site.privacy.whoCanSee.protected':
    'It is protected by a second sign-in step and nobody else has access.',
  'site.privacy.whoCanSee.sharing':
    'We do not sell or share your details. We give them to a court or an authority only when a lawful order makes us.',

  'site.privacy.noTracking.heading': 'No tracking, one cookie',
  'site.privacy.noTracking.none': 'We do no tracking, analytics or advertising.',
  // Followed by what the inventory's cookie holds and when it stops working.
  'site.privacy.noTracking.cookie': 'The website sets one cookie, and only after you sign in.',

  'site.privacy.deleting.heading': 'When you delete your account',
  // After the delete screen's own paragraphs on what is kept and why.
  'site.privacy.deleting.record':
    'Only {responsibleName} can read this record, and only by looking in the database directly. We do not use it to contact you or to recognise you if you join again. When a lawyer has told us whether the rule applies, we will look at this period again and change this notice if it changes.',
  // What becomes of everything else: one line for each outcome the inventory
  // names, with the names of its items.
  'site.privacy.deleting.others': 'What happens to everything else we keep:',
  'site.privacy.outcome.removedAtOnce': 'Removed at once: {items}.',
  'site.privacy.outcome.removedExceptTheRecordOfDeletion':
    'Removed, except one line saying that an account was deleted: {items}.',
  'site.privacy.outcome.createdAndKeptForItsPeriod': 'Written at that moment: {items}.',
  'site.privacy.outcome.staysUnlinkedForItsPeriod':
    'Kept for its usual time, with no link to you: {items}.',
  'site.privacy.outcome.staysForItsPeriod':
    'Kept for its usual time, because deleting an account does not reach it: {items}.',
  'site.privacy.outcome.stopsWorkingAtOnce': 'Stops working at once: {items}.',
  'site.privacy.outcome.holdsNothingAboutYou': 'Holds nothing about you: {items}.',
  // After the delete screen's own sentence on backup copies and the email
  // service's record.
  'site.privacy.deleting.backups':
    'So anything we delete, including your account, stays in the backup copies for about a week longer. We use a copy only to restore the whole database, not to look someone up. If we restore one, we delete again whatever had been deleted since, before the service reopens. If we cannot be sure we have, we will tell every member.',
  'site.privacy.deleting.doNotSend':
    'Ask us, and we will take your address off the do-not-send list.',

  'site.privacy.yourChoices.heading': 'Your choices',
  'site.privacy.yourChoices.copy': 'To get a copy of what we hold about you, write to us.',
  'site.privacy.yourChoices.wrongAddress':
    'If your email address is wrong or changes, write to us. During the pilot we cannot change the address of an account: we delete the account and send you a new invitation.',
  'site.privacy.yourChoices.delete':
    'To delete your account, use the {accountPage} page, or write to us.',
  'site.privacy.yourChoices.withdraw':
    'To withdraw your agreement to our using your email address, delete your account. It is the same thing, because an account cannot work without the address.',
  'site.privacy.yourChoices.nominate':
    'To name someone to act for you if you die or cannot act, write to us with their name and email address, which we then keep with your message.',
  'site.privacy.yourChoices.how':
    'Write from the email address of your account. We do not ask for identity documents.',

  'site.privacy.complaints.heading': 'Complaints',
  'site.privacy.complaints.toUs':
    'If you are unhappy with how we handled your details, write to {contactAddress} and say it is a complaint. {responsibleName} handles complaints and gives you a full answer within {complaintDays} days.',
  'site.privacy.complaints.board':
    "India's data protection law expects you to complain to us first. If that does not settle it, the law gives you the right to complain to the Data Protection Board of India, a government body. When this version was written the Board had been created in law, but we could not confirm that it had started taking complaints. When it does, we will add how to reach it here. Nothing in this notice or in our terms limits your right to go to a court or another authority.",

  'site.privacy.age.heading': 'Age',
  'site.privacy.age.rule':
    '{productName} is for people aged {minimumAge} or over. You declare your age by ticking a box when you join, and we check no documents. If we learn that an account belongs to someone younger, we delete it.',

  'site.privacy.ifSomethingGoesWrong.heading': 'If something goes wrong',
  'site.privacy.ifSomethingGoesWrong.tell':
    'If your details are lost, changed or seen by someone who should not see them, we will tell you by email without delay, and say what happened and what we are doing about it.',

  'site.privacy.changes.heading': 'Changes to this notice',
  'site.privacy.changes.notice':
    'Before this notice changes, we will tell you by email at least {changeNoticeDays} days ahead, and say what is changing. If you do not agree, you can delete your account before the change. A change needed at once for safety, because a law demands it, or because a company we depend on has failed, may come sooner, and the email will say why.',
  'site.privacy.changes.newUses':
    'Before we use your details for anything new, or keep a new kind of detail, we will ask you to agree in the app. An email alone is not enough for that.',
  'site.privacy.changes.rules':
    'Indian rules on how long records must be kept are changing. If one makes us keep something longer than this notice says, we will tell you by email first and change this notice.',
  'site.privacy.changes.earlier': 'To see an earlier version of this notice, write to us.',
  // What changed in each version, for the list the page shows.
  'site.privacy.changeLog.first': 'The first version.',

  // The sign-up screen's own entries follow each of these, word for word.
  'site.privacy.shownWhenYouJoin.heading': 'What you are shown when you join',
  'site.privacy.shownWhenYouJoin.notice':
    'The page where you create your account shows a short notice. These are its words:',
  'site.privacy.shownWhenYouJoin.consent': 'It asks you to agree to this by ticking a box:',
  'site.privacy.shownWhenYouJoin.age': 'And to declare this by ticking another:',

  // ── Public site: the terms ───────────────────────────────────────────────
  //
  // Rendered by `@app/i18n/documents`, in the order of the sections there.
  // The terms ask for no consent to any use of personal data: only the
  // section "Your data" speaks of it, and it points to the privacy notice. A
  // test holds the terms to that, and to no digit being written here.
  // `promises.plain` is word for word what was decided; do not reword it
  // without the founder.
  'site.terms.title': 'Terms',

  'site.terms.whoWeAre.heading': 'Who we are',
  'site.terms.whoWeAre.who':
    '{productName} is run by one person, {responsibleName}, in {responsibleCity}, India. There is no company behind it yet. In these terms "we" means {responsibleName}, and these terms are an agreement between you and {responsibleName}.',
  // Followed by how soon we reply, in the words of `member.contact.replyTime`.
  'site.terms.whoWeAre.contact': 'To reach us, write to {contactAddress}.',
  'site.terms.whoWeAre.postal':
    'If you need a postal address to send a formal notice, write and ask for one.',

  'site.terms.whatThisIs.heading': 'What this is',
  'site.terms.whatThisIs.pilot':
    '{productName} is a small pilot: an early version, free, and open only to people we invite. {productName} is a temporary name and may change. During the pilot we do not check who members are.',

  'site.terms.whoCanJoin.heading': 'Who can join',
  'site.terms.whoCanJoin.who':
    'You can join if we invited you, you live in India and you are {minimumAge} or older. An invitation is for you alone, and we can withdraw it before it is used. If we learn that an account belongs to someone under {minimumAge}, we close it and treat it as deleted.',

  'site.terms.yourAccount.heading': 'Your account',
  'site.terms.yourAccount.one':
    'Your account is for you alone. Do not let anyone else use it. You sign in with a code we send to your email address, so keep access to that mailbox.',

  'site.terms.whatYouMustNotDo.heading': 'What you must not do',
  'site.terms.whatYouMustNotDo.lead': 'You must not:',
  'site.terms.whatYouMustNotDo.otherAccount': "use another person's account",
  'site.terms.whatYouMustNotDo.breakIn': 'try to break in to {productName} or to disrupt it',
  'site.terms.whatYouMustNotDo.findMembers':
    "try to find out whether someone is a member, or tell others that someone is one without that person's permission",

  'site.terms.suspending.heading': 'Suspending an account',
  'site.terms.suspending.when':
    'We may suspend your account if you break these terms, or to protect you, another member or the service. While it is suspended you cannot sign in. To ask about it, or to have the account deleted, write to {contactAddress}.',

  'site.terms.leaving.heading': 'Leaving',
  'site.terms.leaving.how':
    'You can leave at any time by deleting your account from the {accountPage} page. If you cannot sign in, write to us and we will delete it. The privacy notice says what is kept afterwards.',

  'site.terms.promises.heading': 'What we promise and what we do not',
  'site.terms.promises.plain':
    'This pilot is free and run by one person. We provide it as it is and do not promise it will always work or continue. We are not responsible for loss caused by the service being unavailable, changing or ending. Nothing here takes away rights the law gives you that cannot be given up by agreement.',

  'site.terms.pilotEnds.heading': 'If the pilot ends',
  'site.terms.pilotEnds.notice':
    'If we decide to end the pilot, we will tell you by email, {pilotEndNoticeDays} days before where we can. When it ends, every account is treated as deleted, as the privacy notice describes.',

  'site.terms.companyTakesOver.heading': 'If a company takes over',
  'site.terms.companyTakesOver.handover':
    "{responsibleName} may set up a company to run {productName}, and hand the service, this agreement and members' data to it. We will tell you by email at least {handoverNoticeDays} days before that happens. If you do not want this, you can delete your account first.",

  'site.terms.changes.heading': 'Changes to these terms',
  'site.terms.changes.notice':
    'Before these terms change, we will tell you by email at least {changeNoticeDays} days ahead, and say what is changing. If you do not agree, you can delete your account before the change. A change needed at once for safety, because a law demands it, or because a company we depend on has failed, may come sooner, and the email will say why. A correction of spelling or layout gets a new version and no email.',
  'site.terms.changes.limits':
    'We will not add a charge, or take rights over anything members post, by sending an email alone. For that we would ask you to agree first.',
  // What changed in each version, for the list the page shows.
  'site.terms.changeLog.first': 'The first version.',

  'site.terms.feedback.heading': 'Your feedback',
  'site.terms.feedback.use':
    'If you tell us what you think of {productName}, we may use what you say to improve it.',

  'site.terms.yourData.heading': 'Your data',
  'site.terms.yourData.noConsent':
    'Accepting these terms is not consent to any use of your personal data. The privacy notice says what we keep about you, why and for how long, and asks for your agreement separately.',

  'site.terms.law.heading': 'Law',
  'site.terms.law.indian':
    'Indian law applies to these terms. If you have a complaint or a disagreement with us, please write to us first.',
} as const;
