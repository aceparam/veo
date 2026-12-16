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
  // Shown only while profiles are on (add-member-profiles). Plain links: no
  // prompt to fill a profile in.
  'member.home.profile': 'Your profile',
  'member.home.members': 'Members',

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
  // On the sign-up screen, under the links: what to do when a document does
  // not open, so that nobody agrees to something they could not read.
  'member.documents.cannotOpen':
    'If a document does not open, wait until you can read it before you create your account. To ask for a copy, write to {contactAddress}.',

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
  // Who runs the service: the consent sentence below names only a product.
  // The name is a setting of the build (`RESPONSIBLE_PERSON_NAME`), written
  // nowhere in this repository; a build that was given none shows the
  // placeholder the documents show, in square brackets.
  'member.signUp.notice.who': '{productName} is run by one person, {responsibleName}.',
  'member.signUp.notice.collected':
    'We keep your email address and a record of what you agree to on this page. We also keep the times you sign in and last used {productName}, whether you used the website or the app, and changes to your account, such as closing it.',
  'member.signUp.notice.use':
    'We use your email address to send you sign-in codes and essential messages about your account. We use the other records to keep you signed in, to keep your account safe and to show what you agreed to. To stop misuse, we count sign-in attempts for up to a day, using a coded form of your email address and internet address.',
  // Who delivers the emails, where, what it receives and for how long it
  // keeps it: the fact an invited person would least expect. The country's
  // name is the entry `country.*` for the contract's EMAIL_SERVICE_COUNTRY
  // and the number is its EMAIL_SERVICE_RETENTION_DAYS; neither is written
  // here.
  'member.signUp.notice.delivery':
    'A company in {emailCountry} delivers our emails. It receives your email address and keeps each email for up to {emailDays} days.',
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
    'Check your email. If {email} can sign in to {productName}, we have sent it an eight-digit code.',
  'member.code.validity': 'The code works for {minutes} minutes.',
  'member.code.label': 'Eight-digit code',
  'member.code.invalid': 'Enter the eight digits from the email.',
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
  // The same, when the version agreed to is a draft: it was never in force.
  'member.account.agreements.whenDraft':
    'On {date}. Version {version}, a draft that has not been published.',
  // The agreement to show a profile, while the member has one.
  'member.account.agreements.profileShownToMembers':
    'You agreed that every signed-in member may see your profile.',
  'member.account.agreements.profileWhen':
    'On {date}. Terms version {terms}, privacy notice version {privacyNotice}.',
  'member.account.profile': 'Your profile',
  // How a signed-in person reaches us, and asks for a copy of what we hold.
  'member.account.contact':
    'To get a copy of what we hold about you, or to ask a question, write to us at {contactAddress}.',
  'member.account.signOut': 'Sign out',
  'member.account.delete': 'Delete your account',
  'member.account.home': 'Back to home',

  // Member app: the member's own profile (add-member-profiles). Who sees it
  // is said before anything is typed; every field but the name is optional
  // and starts empty; the box starts unticked. Each message about a field
  // says what to do, and never repeats what was typed.
  'member.profile.title': 'Your profile',
  'member.profile.loading': 'Loading your profile.',
  'member.profile.retry': 'Try again',
  'member.profile.whoSees':
    'Every signed-in member of {productName} can see what you save here. Nobody who is not signed in can.',
  'member.profile.onlyName': 'Only a name is needed. Everything else is optional.',
  'member.profile.notChecked': 'Nobody checks what you write, and other members are told so.',
  'member.profile.optional': 'Optional.',
  'member.profile.displayName.label': 'Name',
  'member.profile.displayName.advice': 'The name the other members know you by.',
  'member.profile.formerEmployer.label': 'Former employer',
  'member.profile.role.label': 'Role',
  'member.profile.yearLeft.label': 'Year you left',
  'member.profile.yearLeft.advice': 'Optional. Four digits, such as 2019.',
  // The agreement a member gives before their first profile is saved. It is
  // recorded with the versions of the terms and the privacy notice in force,
  // and covers the rules and the storing (the legal and compliance reviews
  // of task 4.2 of add-member-profiles). Before the box: the copy kept of a
  // removed profile, and links to the two documents, which open at their
  // pages (the sections on profiles are published with them).
  'member.profile.agreement.removedKept':
    'If we remove a profile because it breaks the terms, or because a court or an authority orders it, we keep a copy for {days} days that only we can read, and then delete it.',
  'member.profile.agreement.rulesLink': 'The rules for profiles, in the terms',
  'member.profile.agreement.noticeLink': 'What we do with your profile, in the privacy notice',
  'member.profile.agreement.label':
    'I agree to the rules for profiles in the terms, and that {productName} may store my profile and show it to every signed-in member, as the privacy notice says.',
  'member.profile.agreement.missing':
    'Tick this box to let other members see your profile. We cannot save it without your agreement.',
  // The service asked for the agreement again: a new version of the
  // documents needs it, or it was given to versions no longer in force.
  'member.profile.agreement.again':
    'The terms or the privacy notice have changed. Please read them and tick the box before saving again.',
  'member.profile.error.nameMissing': 'Enter the name the other members know you by.',
  'member.profile.error.tooLong': 'Use at most {max} characters.',
  'member.profile.error.notAllowedCharacter':
    'Remove the character that is not allowed. Characters that hide text or change its direction cannot be used.',
  'member.profile.error.tooManyMarks': 'One letter carries too many accents or marks.',
  'member.profile.error.noLetter': 'The name needs at least one letter or digit.',
  'member.profile.error.reserved':
    'Choose another name. This one could be mistaken for {productName} itself.',
  'member.profile.error.year': 'Enter a year from {earliest} to {latest}, as four digits.',
  // The service refused a field for a reason the app did not foresee.
  'member.profile.error.field': 'This was not accepted. Check it and try again.',
  'member.profile.save': 'Save my profile',
  'member.profile.saved': 'Saved. Other members now see your profile as it is.',
  // The service has not said which documents are current, so no agreement can be given.
  'member.profile.cannotSave': 'We cannot save profiles at the moment. Please try again later.',
  'member.profile.delete': 'Delete my profile',
  'member.profile.deleteConfirm.title': 'Delete your profile?',
  'member.profile.deleteConfirm.body':
    'Your profile and your agreement to show it are removed straight away, and no other member can see it. Your account stays, and you can create a new profile later.',
  'member.profile.deleteConfirm.yes': 'Yes, delete my profile',
  'member.profile.deleteConfirm.no': 'Keep my profile',
  'member.profile.deleted': 'Deleted. Your profile is gone, and your account stays.',
  'member.profile.members': 'See the members',
  'member.profile.home': 'Back to home',

  // Member app: the members list. Every entry says it is not checked.
  'member.members.title': 'Members',
  'member.members.loading': 'Loading the members.',
  'member.members.notChecked': 'Each profile is written by the member and not checked by anyone.',
  'member.members.count.one': '1 member has a profile.',
  'member.members.count.many': '{count} members have a profile.',
  'member.members.empty': 'No member has a profile yet.',
  'member.members.entry.yearLeft': 'Left in {year}',
  'member.members.entry.notChecked': 'Written by the member, not checked.',
  'member.members.retry': 'Try again',
  'member.members.yourProfile': 'Your profile',
  'member.members.home': 'Back to home',

  // Member app: one member's profile. "Not available" is one message for a
  // profile that was deleted, hidden or removed, or an address that is not
  // one, so it cannot tell which.
  'member.memberProfile.loading': 'Loading the profile.',
  'member.memberProfile.notChecked': 'Written by the member. Nobody has checked it.',
  'member.memberProfile.formerEmployer': 'Former employer',
  'member.memberProfile.role': 'Role',
  'member.memberProfile.yearLeft': 'Year left',
  'member.memberProfile.reportAdvice':
    'If this profile breaks the terms, for example because it is about someone else, tell us. Your email app opens a message to us holding the address of this profile.',
  'member.memberProfile.report': 'Report this profile',
  // For a phone with no email app: the address as text, to copy.
  'member.memberProfile.reportAddress':
    'If no email app opens, write to {contactAddress} and include the address of this page.',
  'member.memberProfile.notAvailable.title': 'This profile is not available',
  'member.memberProfile.notAvailable.body':
    'It cannot be shown. The members list shows every profile there is now.',
  'member.memberProfile.retry': 'Try again',
  'member.memberProfile.list': 'Back to the members list',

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
    'We keep it for two reasons. First, it lets us show what you agreed to if a question comes up later. Second, Indian rules for online services can require registration details to be kept for this long after an account is closed. We are not yet sure that rule applies to us, so we keep the record to be safe. It cannot be seen in {productName} and cannot be used to sign in. We will also use it to email you if something goes wrong with your details.',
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
    'We have sent an eight-digit code to {email}. Enter it here to delete your account.',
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
  // "Is being built", because nothing can be posted yet; and what is exited
  // is said, because "voluntary exit" alone can be misread.
  'site.landing.metaDescription':
    '{productName} is being built as a community for people who took early retirement or a voluntary exit from an employer, starting in India.',
  'site.landing.heading': '{productName}',
  'site.landing.description':
    '{productName} is being built as a community for people who took early retirement or a voluntary exit from an employer, starting in India.',
  'site.landing.audience':
    'It is for people who are considering a voluntary exit, going through one, or have completed one.',
  'site.landing.status': 'We are getting {productName} ready. Please check back soon.',

  // Public site: the landing page's links to the two documents.
  'site.landing.documents.terms': 'Terms',
  'site.landing.documents.privacyNotice': 'Privacy notice',

  // Public site: the page around the terms and the privacy notice. The text of
  // each document is rendered by `@app/i18n/documents` and is not here: these
  // are the words of the page itself, which no version covers.
  //
  // Every build but the one that publishes the documents shows them as
  // drafts: with this statement, and with no version presented as in force.
  'site.document.draft.title': 'Draft, not the published document',
  'site.document.draft.body':
    'This text is a draft for checking. It is not in force and nobody has agreed to it. Words in square brackets are still to be filled in or confirmed.',
  // Under the title of a published document. Dates are written out in full.
  'site.document.version.inForce': 'Version {version}, in force since {date}.',
  'site.document.version.takesEffect':
    'Version {version}, published on {publishedDate}. It takes effect on {date}.',
  'site.document.version.untilThen':
    'Until then, version {previous} applies to members who joined before {publishedDate}. Anyone who joins from {publishedDate} agrees to this version.',
  'site.document.contents': 'Contents',
  'site.document.changeLog.heading': 'What changed',
  'site.document.changeLog.version': 'Version {version}, from {date}',
  'site.document.changeLog.draft': 'A draft',
  'site.document.changeLog.agreedWording':
    'The words a person agrees to when they join changed with it.',
  'site.document.changeLog.freshAgreement': 'Members were asked to agree again before it applied.',
  'site.document.homeLink': 'Go to the {productName} home page',

  // Public site: a path the site does not serve.
  'site.notFound.title': 'Page not found',
  'site.notFound.heading': 'Page not found',
  'site.notFound.body': 'We could not find the page you were looking for.',
  'site.notFound.homeLink': 'Go to the {productName} home page',

  // Countries, by the two-letter code a fact or the contract gives. Written so
  // that "a company in {country}" reads properly.
  'country.IN': 'India',
  'country.US': 'the United States',
} as const;
