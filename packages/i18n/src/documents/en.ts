/**
 * English wording of the terms and the privacy notice: every entry under
 * `site.privacy.*` and `site.terms.*`.
 *
 * It is a catalogue of its own, beside `../en.ts`, so that an app which
 * only shows wording does not carry it: the member app imports `@app/i18n`
 * and never this file, and a test of its web export fails if a sentence of
 * the notice turns up there. Only `@app/i18n/documents` reads it; a page
 * gets the words by rendering a document.
 *
 * `{productName}` is filled in as in every other message.
 */
export const documentsEn = {
  // ── Public site: the privacy notice ──────────────────────────────────────
  //
  // The notice is rendered by `@app/i18n/documents`, which decides the order
  // of the sections and fills every placeholder. It is one page in three
  // parts: "In short", the main part, and "The full list". The main part is
  // held to a word limit, so a paragraph's detail is in the full list, under
  // the heading that matches it; nothing was left out to make the main part
  // fit. Three rules, each held by a test:
  //
  // - No digit is written here. Every number is a constant of the contract, a
  //   fact of `@app/i18n/facts`, a number of `documents/stated-numbers.ts` or
  //   a setting of the build.
  // - What the sign-up screen and the delete screen already say is not
  //   written again: the notice renders those entries themselves.
  // - Changing an entry changes what people are told, so the notice's
  //   version is raised with it (`documents/versions.ts`; a test says so).
  //
  // "within a day" and "for up to a day" are said of what the contract keeps
  // for 24 hours at the most, which the service's purge sees to; "about a
  // week" of backup copies kept seven days. The renderer refuses to say
  // either when the number behind it changes.
  //
  // The wording of most paragraphs was settled by the reviews of the first
  // draft (the design of `add-terms-and-privacy-notice`, "The drafted text:
  // reviews of task 3.6"). Do not reword one without that table beside you.
  'site.privacy.title': 'Privacy notice',

  // What a draft shows after a sentence that rests on a fact nobody has
  // confirmed yet. Square brackets mark what is not final: a notice that
  // shows one cannot be published.
  'site.privacy.toConfirm.sentence': '[to be confirmed]',

  // ── "In short" ──
  // Eight lines that are honest on their own: who runs it and that it is not
  // a company; what is asked for and what else is kept; no selling, tracking
  // or advertising; the two companies, what each does and where; who can see
  // details; deletion and the one record kept; the age; where to write.
  'site.privacy.inShort.heading': 'In short',
  'site.privacy.inShort.who':
    '{productName} is a small pilot run by one person, {responsibleName}, not a company.',
  'site.privacy.inShort.kept':
    'The only thing we ask you for is your email address. We also keep a record of what you agreed to and of when you sign in.',
  'site.privacy.inShort.use':
    'We use these only to run your account. No tracking, no advertising, and we do not sell your details.',
  // Said only while the host and the email company are in one country.
  'site.privacy.inShort.companies':
    'Two companies in {country} work for us: one runs our server and database, at its site in {hostCity}; one delivers our emails and keeps each for up to {emailDays} days, so its records show who our members are.',
  'site.privacy.inShort.whoCanSee': 'On our side only {responsibleName} can see your details.',
  'site.privacy.inShort.delete':
    'You can delete your account in the app at any time. We then keep one record, with your email address, for {closedDays} days.',
  'site.privacy.inShort.age': '{productName} is for people aged {minimumAge} or over.',
  'site.privacy.inShort.contact': 'To ask a question or to complain, write to {contactAddress}.',

  // ── The main part ──
  'site.privacy.whoIsResponsible.heading': 'Who is responsible',
  'site.privacy.whoIsResponsible.who':
    '{productName} is a small pilot run by one person, {responsibleName}, in {responsibleCity}, India. There is no company behind it yet. Where this notice says "we", it means {responsibleName}, who decides what is kept and why and is answerable to you for it.',
  // Followed by how soon we reply, in the words of `member.contact.replyTime`.
  'site.privacy.whoIsResponsible.contact':
    'To ask a question, use any of your choices below or complain, write to {contactAddress}.',
  'site.privacy.whoIsResponsible.postal':
    'If you need a postal address to send a formal notice, write and ask for one.',
  // What the company then holds follows this sentence in the full list.
  'site.privacy.whoIsResponsible.company':
    'If a company is set up to run {productName}, we will tell you by email at least {handoverNoticeDays} days before it takes over, and name it.',

  // What we keep, summed up: one sentence for each group of the inventory
  // (`summaryGroups` in `@app/i18n/facts`), in its order. A group's
  // placeholders are the names of the periods of its items. The item-by-item
  // list is in the last part of the notice.
  'site.privacy.whatWeKeep.heading': 'What we keep and for how long',
  'site.privacy.group.whileYouHaveAnAccount':
    'For as long as you have an account we keep your email address and what you agreed to.',
  'site.privacy.group.signingIn':
    'A sign-in is kept until {endedDays} days after it ends, and what happened to your account for {eventDays} days.',
  'site.privacy.group.withinADay':
    'Unused codes and counts of sign-in attempts are deleted within a day.',
  'site.privacy.group.invitation':
    'The invitation you used is deleted {keptDays} days after you use it.',
  'site.privacy.group.afterDeletion':
    'After you delete your account one record is kept for {closedDays} days.',
  'site.privacy.group.emailService':
    'Our email service keeps each email for up to {emailDays} days, and a do-not-send list.',
  'site.privacy.group.hosting':
    "Our hosting company keeps backup copies for about a week, and our server's log is kept for up to {logDays} days.",
  'site.privacy.group.writingToUs':
    'What you write to us is deleted {threadDays} days after the matter is closed.',
  'site.privacy.whatWeKeep.fullList':
    'The full list at the end of this notice has every record, with why we keep it, and more on each section.',
  'site.privacy.whatWeKeep.notKept':
    'We do not ask for your name, phone number, date of birth or location, and there are no passwords.',
  // Between the parts of a list written in one sentence.
  'site.privacy.listSeparator': '; ',

  'site.privacy.notAMember.heading': 'If you are not a member',
  'site.privacy.notAMember.counts':
    'We may hold something about you for a short time even if you are not a member. Whenever anyone types an email address into the sign-in page, we count it, so that nobody can flood an address with codes or guess a code. We do not store the address for this, only a coded form of it and of the internet address the request came from, deleted within a day. We send an email only if the address already has an account, or if the person typing it holds a valid invitation.',
  'site.privacy.whereItIsKept.heading': 'Where it is kept and which companies are involved',
  'site.privacy.whereItIsKept.host':
    'Our database and our server are run by {hostName}, a company in {hostCountry}, at its site in {hostPlace}.',
  // True whatever the host answers: it is about what its pages leave unsaid.
  'site.privacy.whereItIsKept.hostBackups':
    'Its pages do not say whether its backup copies stay there, so they may be kept in another country.',
  'site.privacy.whereItIsKept.email':
    'Our emails are delivered by {emailCompany}, a company in {emailCountry}. Each time we email you, it receives your email address and the text of the email, which can include a code.',
  'site.privacy.whereItIsKept.emailKeeps':
    'It keeps both for up to {emailDays} days in {emailPlace}, and uses other companies there to run its service.',
  // What we do, and then what its terms say of its own records. Neither
  // sentence says that it acts only on our instructions.
  'site.privacy.whereItIsKept.emailPurpose':
    'We give it your details for one purpose: to deliver our emails.',
  'site.privacy.whereItIsKept.emailOwnUse':
    'Its terms also let it keep and use its own records of how its service is used, to keep that service safe and working and to run its business.',
  'site.privacy.whereItIsKept.mailbox':
    'Messages sent to {contactAddress} are kept by {mailboxProvider}, a company in {mailboxCountry}.',
  'site.privacy.whereItIsKept.others':
    'The full list names two more companies, which are not given your email address.',

  'site.privacy.whoCanSee.heading': 'Who can see it',
  'site.privacy.whoCanSee.who':
    "On our side, one person can see your details: {responsibleName}. No other person works on {productName}. {responsibleName} does not look at members' details as a matter of course, but can when it is needed to run the service or answer you.",
  'site.privacy.whoCanSee.what':
    "That means your email address and account records in our database, and, in our email service's own records, a list of the emails we sent in the last {emailDays} days, with the address each went to and its text. That list shows who was sent a code and when, so it works as a list of members and of when each asked to sign in.",
  'site.privacy.whoCanSee.staff':
    "Staff of the companies named in this notice can reach what their company holds, under that company's own rules.",
  'site.privacy.whoCanSee.sharing':
    'We do not sell your details. We give them to nobody except the companies named in this notice, which need them to run the service, and in two other cases. We give details to a court or an authority when the law makes us. And we may show a lawyer or a court the record of what you agreed to if there is a dispute with you.',

  'site.privacy.noTracking.heading': 'No tracking, one cookie',
  'site.privacy.noTracking.none': 'We do no tracking, analytics or advertising.',
  // What the cookie holds and when it stops working is in the full list.
  'site.privacy.noTracking.cookie': 'The website sets one cookie, and only after you sign in.',

  'site.privacy.deleting.heading': 'When you delete your account',
  // After the delete screen's own paragraphs on what is kept and why.
  'site.privacy.deleting.record':
    'On our side only {responsibleName} can read this record, directly in the database. We note which of those emails we sent, and do not use it to recognise you if you join again.',

  'site.privacy.yourChoices.heading': 'Your choices',
  'site.privacy.yourChoices.copy': 'To get a copy of what we hold about you, write to us.',
  'site.privacy.yourChoices.wrongAddress':
    'If your email address is wrong or changes, write to us. During the pilot we cannot change the address of an account: we delete the account and send you a new invitation.',
  'site.privacy.yourChoices.delete':
    'To delete your account, use the {accountPage} page, or write to us.',
  'site.privacy.yourChoices.withdraw':
    'To withdraw your agreement to our using your email address, delete your account. It is the same thing, because an account cannot work without the address. The section on deleting your account says what we keep afterwards.',
  'site.privacy.yourChoices.how':
    'Write from the email address the request is about. If you can no longer use that address, write from another and we will check it is you in another way. We do not ask for identity documents. If you are not a member, you can ask the same way.',
  'site.privacy.yourChoices.when':
    'We do what you ask, or tell you why we cannot, within {requestAnswerDays} days.',

  'site.privacy.complaints.heading': 'Complaints',
  'site.privacy.complaints.toUs':
    'If you are unhappy with how we handled your details, write to {contactAddress} and say it is a complaint. {responsibleName} handles complaints and gives you a full answer within {complaintDays} days of receiving it.',
  'site.privacy.complaints.outside':
    'The full list says which outside body there is, and what we know of it.',
  'site.privacy.complaints.courts':
    'Nothing in this notice or in our terms limits your right to go to a court or another authority.',

  'site.privacy.age.heading': 'Age',
  'site.privacy.age.rule':
    '{productName} is for people aged {minimumAge} or over. You declare your age by ticking a box when you join, and we check no documents. If we learn that an account belongs to someone younger, we delete it.',

  'site.privacy.ifSomethingGoesWrong.heading': 'If something goes wrong',
  // No rule in force sets a time, so none is promised: "without delay".
  'site.privacy.ifSomethingGoesWrong.tell':
    'If your details are lost, changed or seen by someone who should not see them, we will tell you by email without delay: what happened, what it may mean for you, what we are doing about it and what you can do.',

  'site.privacy.changes.heading': 'Changes to this notice',
  'site.privacy.changes.notice':
    'Before this notice changes, we will tell you by email at least {changeNoticeDays} days ahead, and say what is changing. If you do not agree, you can delete your account before the change. A change needed at once for safety, because a law demands it, or because a company we depend on has failed, may come sooner, and the email will say why. A correction of spelling or layout gets a new version and no email.',
  'site.privacy.changes.newUses':
    'Before we use your details for anything new, or keep a new kind of detail, we will ask you to agree in the app. An email alone is not enough for that.',
  'site.privacy.changes.earlier': 'To see an earlier version of this notice, write to us.',
  // What changed in each version, for the list the page shows.
  'site.privacy.changeLog.first': 'The first version.',
  'site.privacy.changeLog.afterReview': 'A draft, rewritten after it was reviewed.',
  'site.privacy.changeLog.noticesEmailed':
    'A draft that also lists, with your account, which notices we emailed you.',
  'site.privacy.changeLog.requestListWidened':
    'A draft that also keeps your email address in our list of requests when we delete or suspend your account without being asked.',
  'site.privacy.changeLog.secondReview':
    'A draft, corrected after a second review: every kind of essential message, and why we record which notices we emailed you.',
  'site.privacy.changeLog.formerMembersTold':
    'A draft that also tells you if something goes wrong with your details after you delete your account, while we keep its record.',
  'site.privacy.changeLog.wrongCodes':
    'A draft that also says what we keep when a wrong code is entered: when the count began and when the next try is allowed.',
  'site.privacy.changeLog.thirdReview':
    'A draft, corrected after a third review: the record kept after you delete your account may be used to email you if something goes wrong with your details, and the record of notices we email covers every notice, not only changes.',

  // The sign-up screen's own entries follow each of these, word for word:
  // the sentence a person agrees to, and the declaration of age. The short
  // notice of that screen is not repeated here; a copy of the screen is kept
  // with each version.
  'site.privacy.whatYouAgreeTo.heading': 'What you agree to when you join',
  'site.privacy.whatYouAgreeTo.consent':
    'When you join, you are asked to agree to this by ticking a box:',
  'site.privacy.whatYouAgreeTo.age': 'And to declare this by ticking another:',

  // ── "The full list" ──
  // The last part of the notice: every record item by item, and the detail
  // of the main part's sections, each under a heading of its own.
  'site.privacy.fullList.heading': 'The full list',

  // Every record: rendered from the inventory of `@app/i18n/facts`. Each
  // place, item, purpose and outcome below is the wording for the identifier
  // of the same name there, and an item's placeholders are the names of its
  // periods. A new identifier without an entry here does not compile.
  'site.privacy.everyRecord.heading': 'Every record, by where it is kept',
  'site.privacy.everyRecord.intro':
    'These are the records that hold something about you, by where they are kept.',
  'site.privacy.everyRecord.personal':
    '{responsibleName} invited you personally and so knows who you are; messages the two of you exchange outside {productName} are not covered by this notice.',
  // After what an item holds: its purposes, joined by the separator.
  'site.privacy.everyRecord.why': 'Why: {purposes}.',
  'site.privacy.everyRecord.whileAccountExists': 'Kept for as long as you have an account.',
  'site.privacy.everyRecord.workingMemory':
    "Our server's working memory, and the disk space it uses as extra memory, can hold fragments of what it is handling. We do not read them and cannot search them.",
  'site.privacy.everyRecord.noDevice':
    'We keep no description of your phone or computer: no model, no browser name, no device number.',
  'site.privacy.everyRecord.internetAddress':
    "Our database and our server's log do not hold the internet address (IP address) you connect from, only the coded form described below.",
  // That the host keeps such records, and for how long, is to confirm.
  'site.privacy.everyRecord.hostSeesAddress':
    "Our hosting company's network carries your connection, so it sees that address and keeps its own records.",
  'site.privacy.everyRecord.emailsToUs':
    'An email you write to us arrives with the technical details every email carries, which can include an internet address.',
  'site.privacy.everyRecord.rules':
    'New Indian rules on how long records must be kept are expected, and we do not yet know what they will ask. If one makes us keep something longer than this notice says, we will tell you by email first and change this notice.',

  'site.privacy.place.database': 'In our database',
  'site.privacy.place.databaseBackups': 'In backup copies of the database',
  'site.privacy.place.databaseLog': "In the database's own log",
  'site.privacy.place.serverLogs': "In our server's log",
  'site.privacy.place.hostNetworkRecords': "In our hosting company's network records",
  'site.privacy.place.hostConsole': 'In a console our hosting company runs',
  'site.privacy.place.emailCompany': 'At our email service',
  'site.privacy.place.contactMailbox': 'In our contact mailbox',
  'site.privacy.place.ownNotes': "In {responsibleName}'s own notes",
  'site.privacy.place.memberBrowser': 'In your own browser',

  'site.privacy.purpose.sendSignInCodes': 'to send you sign-in codes',
  'site.privacy.purpose.essentialAccountMessages':
    'to send you essential messages about your account',
  'site.privacy.purpose.keepYouSignedIn': 'to keep you signed in',
  'site.privacy.purpose.keepAccountSafe': 'to keep your account safe',
  'site.privacy.purpose.showWhatYouAgreedTo': 'to show what you agreed to',
  'site.privacy.purpose.showWhichNoticesWeSent': 'to show which notices we sent you',
  'site.privacy.purpose.inviteOnlyJoining': 'so that only invited people can join',
  'site.privacy.purpose.stopMisuse': 'to stop misuse',
  'site.privacy.purpose.ruleThatMayApply': 'because a rule may apply that asks for it',
  'site.privacy.purpose.deliverEmails': 'to deliver our emails',
  'site.privacy.purpose.avoidSendingToFailedAddresses':
    'so that the email service does not write again to an address that failed',
  'site.privacy.purpose.recoverFromFailure': 'to recover from a failure',
  'site.privacy.purpose.findFaults': 'to find faults',
  'site.privacy.purpose.keepServerSafe': 'to keep the server safe',
  'site.privacy.purpose.hostsOwnOperation': 'the hosting company keeps it to run its own service',
  'site.privacy.purpose.answerYou': 'to answer you',

  // Each item: its name, as it reads inside a sentence, and what it holds
  // with how long it is kept. Where a place holds one item only, the place's
  // name is shown and the item's is not. `{kept}` is a sentence of its own,
  // one of `site.privacy.kept.*`: for a period that a company may turn out
  // not to state.
  'site.privacy.item.account.name': 'your account',
  'site.privacy.item.account.holds':
    'Your email address, an account number, the date you joined, whether the account is suspended, and which notices we emailed you.',
  'site.privacy.item.agreements.name': 'what you agreed to',
  'site.privacy.item.agreements.holds':
    'Each box you ticked when you joined, the version you were shown and the time.',
  'site.privacy.item.sessions.name': 'your sign-ins',
  'site.privacy.item.sessions.holds':
    'For each phone or browser you sign in on: a coded form of its sign-in secret, whether it is the website or the app, and when the sign-in began, was last used and ends. A sign-in ends after {idleDays} days without use, or {maxDays} days after it began, and we delete its record {endedDays} days later.',
  'site.privacy.item.pendingCodes.name': 'codes not yet used',
  'site.privacy.item.pendingCodes.holds':
    'Your email address, a coded form of the code, what the code is for, when it was asked for and stops working, and the number of wrong tries. While you are joining, also your invitation and the versions you agreed to. A code works for {codeMinutes} minutes. We delete it when it is used, or else within a day.',
  'site.privacy.item.invitations.name': 'the invitation you used',
  'site.privacy.item.invitations.holds':
    'A coded form of its code, a short label of ours that does not name you, its dates and the account it created. It can be used for {usableDays} days, and we delete it {keptDays} days after it is used or runs out.',
  'site.privacy.item.limitCounts.name': 'counts of sign-in attempts',
  // A count of wrong codes also holds when it began and when the next try is
  // allowed (decision 4 of harden-sign-in). "An email or internet address"
  // makes room for it within the notice's 3,700 words.
  'site.privacy.item.limitCounts.holds':
    'A coded form of an email or internet address, the count, when it began and when you may try again. Deleted within a day.',
  'site.privacy.item.accountEvents.name': 'the record of what happened to your account',
  'site.privacy.item.accountEvents.holds':
    'Your account number, what happened and when: created, signed in, suspended, restored, signed out everywhere, deleted. Each line is kept for {eventDays} days.',
  'site.privacy.item.closedAccountRecord.name': 'the record of a deleted account',
  'site.privacy.item.closedAccountRecord.holds':
    'Written when you delete your account and kept for {closedDays} days. The section on deleting your account says what it holds and why.',
  'site.privacy.item.sentEmails.name': 'the emails we sent you',
  'site.privacy.item.sentEmails.holds':
    'Your email address, the subject, the text, with any code, and the time. Kept for up to {emailDays} days.',
  'site.privacy.item.doNotSendList.name': 'the do-not-send list',
  'site.privacy.item.doNotSendList.holds':
    'Your email address, if an email to you could not be delivered or was marked as spam. Kept {listed}.',
  'site.privacy.item.databaseBackups.name': 'backup copies',
  'site.privacy.item.databaseBackups.holds':
    'Everything in the database, copied every day. Each copy is overwritten within about a week.',
  'site.privacy.item.serverLogs.name': "our server's log",
  'site.privacy.item.serverLogs.holds':
    "The time, route and result of each request, and the names of failures, with no email address and no internet address of anyone using {productName}. The same log notes every attempt to log in to the server as its administrator, with the internet address it came from: that is {responsibleName}, the tool that installs new versions, and strangers' programs that try every server on the internet. Using {productName} is not such an attempt. Kept for up to {logDays} days.",
  'site.privacy.item.databaseLog.name': "the database's own log",
  'site.privacy.item.databaseLog.holds':
    'Error lines, which can show a stored value such as an email address, and statements with the time they took. {kept}',
  'site.privacy.item.hostNetworkRecords.name': "the hosting company's network records",
  'site.privacy.item.hostNetworkRecords.holds':
    'The internet address of each connection to our server. {kept}',
  'site.privacy.item.hostConsole.name': "what is typed in the hosting company's console",
  'site.privacy.item.hostConsole.holds':
    'When {responsibleName} acts on one account by hand, for example to delete it at your request, your email address is typed and shown in a console the hosting company runs. {kept}',
  'site.privacy.item.contactMessages.name': 'what you wrote to us',
  'site.privacy.item.contactMessages.holds':
    'Your email address, name and messages between us. Deleted {threadDays} days after the matter is closed.',
  'site.privacy.item.requestList.name': 'the line in our list of requests',
  'site.privacy.item.requestList.holds':
    'A list of requests and of things that went wrong: the date, what was asked and what was done. When we delete or suspend your account, whether you asked or not, the line also holds your email address for {addressDays} days, so that we can do it again if we restore a backup copy. Then we strike the address out. The line itself is deleted after {lineDays} days.',
  'site.privacy.item.sessionCookie.name': 'the sign-in cookie',
  'site.privacy.item.sessionCookie.holds':
    'One cookie, set only after you sign in. It holds the secret that keeps you signed in, and stops working when you sign out, after {idleDays} days without use, or {maxDays} days after you signed in.',

  // How long, as a sentence of its own: what `{kept}` in an item's entry is
  // filled with. The last is an answer the hosting company may give, and is
  // said of its records only.
  'site.privacy.kept.for': 'Kept {period}.',
  'site.privacy.kept.notStated': 'The hosting company does not say how long.',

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

  // The sentence a person agrees to speaks of "essential messages about my
  // account". This is what they are.
  'site.privacy.essentialMessages.heading': 'Essential messages',
  // The legal review's list of 2026-12-01, which takes in messages about a
  // member's own account and a change of name, and a sentence on answering
  // what a person writes, so that "nothing else" is true.
  'site.privacy.essentialMessages.what':
    'Essential messages are: codes to sign in or to confirm deleting your account; notice of a change to the terms, this notice or our name; notice that the pilot is ending or a company is taking over; telling you if something has gone wrong with your details; and messages about your own account, such as a suspension. We also answer what you write to us. We send nothing else: no newsletters and no advertising.',

  'site.privacy.codedForm.heading': 'How the coded form works',
  'site.privacy.codedForm.how':
    'To count sign-in attempts we do not store an email address or an internet address. We store a coded form of each, made with a key that changes every day. The coded form cannot be turned back into the address, but someone with our key could check a guess against it, so we treat it as personal data and delete it within a day.',

  'site.privacy.ifYouDidNotJoin.heading': 'If you started to join, or wrote to us',
  'site.privacy.ifYouDidNotJoin.joining':
    'If you start to join with an invitation and do not finish, or someone with an invitation types your address by mistake, we hold that email address and the boxes ticked for up to a day, and our email service keeps the email it sent for up to {emailDays} days.',
  'site.privacy.ifYouDidNotJoin.writing':
    'If you write to {contactAddress}, we keep your message for up to {threadDays} days after the matter is closed.',

  // What becomes of each record: one line for each outcome the inventory
  // names, with the names of its items. Then what the main part's section on
  // deleting an account leaves to this list.
  'site.privacy.afterDeletion.heading': 'What becomes of each record when you delete your account',
  'site.privacy.outcome.removedAtOnce': 'Removed at once: {items}.',
  'site.privacy.outcome.removedExceptTheRecordOfDeletion':
    'Removed, except one line saying that an account was deleted: {items}.',
  'site.privacy.outcome.createdAndKeptForItsPeriod': 'Written at that moment: {items}.',
  'site.privacy.outcome.staysUnlinkedForItsPeriod':
    'Kept for its usual time, no longer tied to an account: {items}.',
  'site.privacy.outcome.staysForItsPeriod':
    'Kept for its usual time, because deleting an account does not reach it: {items}.',
  'site.privacy.outcome.stopsWorkingAtOnce': 'Stops working at once: {items}.',
  'site.privacy.outcome.holdsNothingAboutYou': 'Holds nothing about you: {items}.',
  'site.privacy.afterDeletion.recordPeriod':
    'Once a lawyer tells us whether the rule applies to this record, we will review its period and change this notice if it changes.',
  // The delete screen's own sentence on backup copies and the email
  // service's record is in the main part's section on deleting an account,
  // and is not repeated here.
  'site.privacy.afterDeletion.backups':
    'Anything we delete stays in the backup copies for about a week longer. We use a copy only to restore the whole database, not to look someone up. If we restore one, we delete again whatever had been deleted since, before the service reopens. If we cannot be sure we have, we will tell every member.',
  'site.privacy.afterDeletion.doNotSend':
    'Ask us, and we will take your address off the do-not-send list.',
  // The terms point here for what happens when the pilot ends.
  'site.privacy.afterDeletion.pilotEnds':
    'If the pilot ends, every account is deleted in the same way, and the records kept after deletion are deleted when their time is up.',

  'site.privacy.companies.heading': 'More about the companies',
  'site.privacy.companies.emailDelete':
    "We cannot shorten the period our email service keeps emails for, or delete one person's emails ourselves; we can ask it to.",
  'site.privacy.companies.emailTracking':
    'We have switched tracking off: nothing tells it or us whether you opened an email.',
  'site.privacy.companies.emailDoNotSend':
    'If an email to you cannot be delivered or is marked as spam, it keeps your address on a do-not-send list {listed}.',
  'site.privacy.companies.emailMove':
    'If we move to another email service, we will change this notice and tell you first.',
  'site.privacy.companies.opening':
    "We open the email service's pages once a week to check its settings and its do-not-send list, and open the list of sent emails only to fix a delivery problem or to answer a request of yours.",
  'site.privacy.companies.protected':
    'Our account there is protected by a second sign-in step and {responsibleName} is its only user.',
  'site.privacy.companies.yourProvider':
    'Whoever provides your own email can read what we send you, and our emails stay in your mailbox until you delete them.',
  'site.privacy.companies.dns':
    "{dnsCompany} looks after our domain name and answers the lookups that find our server. For {lookupDays} days it keeps a record of each lookup: which of our names was asked for and the internet address that asked, which is normally your internet provider's and not your own.",
  'site.privacy.companies.dnsNotCarried':
    'Connections to {productName} do not pass through it, and it is not given your email address.',
  'site.privacy.companies.codeHost':
    'Our code is kept at {codeHost}. Nothing about members goes there.',
  // No other person works on the product; a tool does. The runbook forbids
  // giving it anything about a member, which is what makes this true.
  'site.privacy.companies.aiTool':
    "{responsibleName} builds {productName} with the help of an AI coding tool, which is not given members' details.",

  // What the law is said to ask is said as our reading, and as unconfirmed:
  // parts of the Act have not started.
  'site.privacy.outsideBody.heading': 'Complaining to an outside body',
  'site.privacy.outsideBody.law':
    'India has a data protection law, the Digital Personal Data Protection Act. Parts of it do not apply yet, and no lawyer has yet confirmed for us which parts apply to this pilot today. As we read it, it asks you to complain to us first and, if that does not settle it, lets you complain to the Data Protection Board of India, a government body.',
  // Checked again at every version: the fact
  // `dataProtectionBoard.knownToTakeComplaints`, with the date it was read.
  'site.privacy.outsideBody.board':
    'When this version was written the Board had been created in law, but we could not confirm that it had started taking complaints. When we know how to reach it, we will add that here.',

  // The consent sentence names the product and not the person, so a change
  // of name is said to change nothing else. The sentence on a company
  // taking over, from the main part, comes before `after`.
  'site.privacy.takeover.heading': 'If the name changes or a company takes over',
  'site.privacy.takeover.name':
    '{productName} is a temporary name. If it changes, we will tell you by email, and nothing else about what you agreed to changes.',
  'site.privacy.takeover.after':
    'From that day the company holds what this notice lists, may use it only as this notice says, and is answerable to you for it. If you do not want that, delete your account before that day. The record kept after an account is deleted passes to the company for the rest of its {closedDays} days.',

  // ── Public site: the terms ───────────────────────────────────────────────
  //
  // Rendered by `@app/i18n/documents`, in the order of the sections there.
  // The terms ask for no consent to any use of personal data: only the
  // section "Your data" speaks of it, and it points to the privacy notice. A
  // test holds the terms to that, and to no digit being written here.
  // `promises.plain` is word for word what was decided, with the one
  // sentence the legal review added ("We are also not responsible for what
  // another member does."); do not reword it without the founder.
  'site.terms.title': 'Terms',

  'site.terms.whoWeAre.heading': 'Who we are',
  'site.terms.whoWeAre.who':
    '{productName} is run by one person, {responsibleName}, in {responsibleCity}, India. There is no company behind it yet. In these terms "we" means {responsibleName}, and these terms are an agreement between you and {responsibleName}.',
  // How the agreement is made. The words in quotation marks are the label of
  // the box, `member.signUp.terms.label`, without its full stop; a test
  // holds the two together.
  'site.terms.whoWeAre.accepting':
    'You accept these terms by ticking the box "I accept the terms" when you create your account. The {accountPage} page shows the version you accepted.',
  // Followed by how soon we reply, in the words of `member.contact.replyTime`.
  'site.terms.whoWeAre.contact': 'To reach us, write to {contactAddress}.',
  'site.terms.whoWeAre.postal':
    'If you need a postal address to send a formal notice, write and ask for one.',

  'site.terms.whatThisIs.heading': 'What this is',
  'site.terms.whatThisIs.pilot':
    '{productName} is a small pilot: an early version, free, and open only to people we invite.',
  'site.terms.whatThisIs.name':
    '{productName} is a temporary name. If it changes we will tell you by email, and nothing else changes: your agreement is still with {responsibleName}.',
  'site.terms.whatThisIs.notChecked':
    "During the pilot we do not check anyone's identity or work history, so being a member proves nothing about a person.",
  'site.terms.whatThisIs.boundary':
    'These terms are written for the pilot. Before it opens to more people or does more than this, we will write new ones and tell you.',

  'site.terms.whoCanJoin.heading': 'Who can join',
  'site.terms.whoCanJoin.who':
    'You can join if we invited you, you live in India and you are {minimumAge} or older. By creating an account you tell us that the last two are true. If you move out of India, tell us. An invitation is for you alone, and we can withdraw it before it is used. If we learn that an account belongs to someone under {minimumAge}, we delete it. The privacy notice says what is kept afterwards.',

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
    'We may suspend your account if you break these terms, or to protect you, another member or the service. We will tell you that we have, and why, as soon as we can. While it is suspended you cannot sign in. We may also end your membership: at once if you break these terms in a serious way or no longer meet the conditions for joining, and otherwise by telling you {membershipEndNoticeDays} days ahead. Your account is then deleted. To ask about a suspension, or to have the account deleted, write to {contactAddress}.',

  'site.terms.leaving.heading': 'Leaving',
  'site.terms.leaving.how':
    'You can leave at any time by deleting your account from the {accountPage} page. If you cannot sign in, write to us and we will delete it. The privacy notice says what is kept afterwards.',
  'site.terms.leaving.ends':
    'When your account is deleted, this agreement ends. Three things carry on: you still must not tell others who is a member, the section on what we promise still applies, and we may still use feedback you gave.',

  'site.terms.promises.heading': 'What we promise and what we do not',
  'site.terms.promises.plain':
    'This pilot is free and run by one person. We provide it as it is and do not promise it will always work or continue. We are not responsible for loss caused by the service being unavailable, changing or ending. We are also not responsible for what another member does. Nothing here takes away rights the law gives you that cannot be given up by agreement.',

  'site.terms.pilotEnds.heading': 'If the pilot ends',
  'site.terms.pilotEnds.notice':
    'If we decide to end the pilot, we will tell you by email, {pilotEndNoticeDays} days before where we can. When it ends we delete every account. The privacy notice says what is kept after an account is deleted and for how long.',

  // The terms say who takes whose place; what the company then holds is for
  // the privacy notice, so no word for personal data is used here.
  'site.terms.companyTakesOver.heading': 'If a company takes over',
  'site.terms.companyTakesOver.handover':
    "{responsibleName} may set up a company to run {productName}. The company would then take {responsibleName}'s place in this agreement, on these same terms. We will tell you by email at least {handoverNoticeDays} days before, with the company's name and address. If you do not want this, delete your account before that day. {responsibleName} stays answerable to you for anything that happened before it. The privacy notice says what happens to what we keep about you.",

  'site.terms.changes.heading': 'Changes to these terms',
  'site.terms.changes.notice':
    'Before these terms change, we will tell you by email at least {changeNoticeDays} days ahead, and say what is changing. If you do not agree, you can delete your account before the change. If you keep your account after that day, the new terms apply to you. A change needed at once for safety, because a law demands it, or because a company we depend on has failed, may come sooner, and the email will say why. You can still delete your account at any time. A correction of spelling or layout gets a new version and no email.',
  'site.terms.changes.limits':
    'We will not add a charge, or take rights over anything members post, by sending an email alone. For that we would ask you to agree first.',
  // What changed in each version, for the list the page shows.
  'site.terms.changeLog.first': 'The first version.',
  'site.terms.changeLog.afterReview': 'A draft, rewritten after it was reviewed.',
  'site.terms.changeLog.conditionsNamed':
    'A draft that says which of the conditions for joining you confirm when you create an account.',

  'site.terms.feedback.heading': 'Your feedback',
  'site.terms.feedback.use':
    'If you tell us what you think of {productName}, we may use your ideas to improve it, without paying you or naming you. We will not publish what you say, or tell anyone who said it, without asking you first.',

  'site.terms.yourData.heading': 'Your data',
  'site.terms.yourData.noConsent':
    'Accepting these terms is not consent to any use of your personal data. The privacy notice says what we keep about you, why and for how long. We ask for your agreement to that separately, when you join.',

  'site.terms.law.heading': 'Law',
  'site.terms.law.indian':
    'Indian law applies to these terms. If you have a complaint or a disagreement with us, please write to us first. Nothing in these terms stops you going to a court or an authority.',
} as const;
