import type { DocumentOnlyMessageKey } from '../src/documents/index.ts';
import type { MessageKey } from '../src/index.ts';

/**
 * The values each message needs from whoever shows it, besides
 * `{productName}`, which the lookup fills in. A message that is not listed
 * needs none.
 *
 * The screens and the emails are written against these names, so a name is
 * not changed once it is here.
 */
export const messagePlaceholders: Partial<Record<MessageKey, readonly string[]>> = {
  'member.home.signedInAs': ['email'],
  'member.contact.address': ['contactAddress'],
  'member.contact.replyTime.many': ['days'],
  'member.error.tooManyRequests.many': ['minutes'],
  'member.signUp.notice.who': ['responsibleName'],
  'member.signUp.notice.delivery': ['emailCountry', 'emailDays'],
  'member.signUp.notice.withdraw': ['days'],
  'member.signUp.notice.contact': ['contactAddress'],
  'member.code.body': ['email'],
  'member.code.validity': ['minutes'],
  'member.account.joined': ['date'],
  'member.account.agreements.when': ['date', 'version'],
  'member.account.contact': ['contactAddress'],
  'member.deleteAccount.kept': ['days'],
  'member.deleteAccount.copies': ['emailDays'],
  'member.deleteAccount.confirmation': ['email'],
  'member.deleteAccount.code.body': ['email'],
  'member.deleteAccount.done.body': ['days'],
  'email.signIn.code': ['code'],
  'email.signIn.validity': ['minutes'],
  'email.deleteAccount.code': ['code'],
  'email.deleteAccount.validity': ['minutes'],
  'email.contact.address': ['contactAddress'],
  'email.contact.replyTime.many': ['days'],
};

/**
 * The same for the entries of the privacy notice and the terms. No page
 * fills these: the renderer of `@app/i18n/documents` does, from the
 * contract's periods, the facts, the stated numbers and the settings of the
 * build. An item's or a group's placeholders are the names of its periods in
 * the inventory.
 */
export const documentMessagePlaceholders: Partial<
  Record<DocumentOnlyMessageKey, readonly string[]>
> = {
  'site.privacy.inShort.who': ['responsibleName'],
  'site.privacy.inShort.companies': ['country', 'hostCity', 'emailDays'],
  'site.privacy.inShort.whoCanSee': ['responsibleName'],
  'site.privacy.inShort.delete': ['closedDays'],
  'site.privacy.inShort.age': ['minimumAge'],
  'site.privacy.inShort.contact': ['contactAddress'],
  'site.privacy.whoIsResponsible.who': ['responsibleName', 'responsibleCity'],
  'site.privacy.whoIsResponsible.contact': ['contactAddress'],
  'site.privacy.whoIsResponsible.company': ['handoverNoticeDays'],
  'site.privacy.group.signingIn': ['endedDays', 'eventDays'],
  'site.privacy.group.invitation': ['keptDays'],
  'site.privacy.group.afterDeletion': ['closedDays'],
  'site.privacy.group.emailService': ['emailDays'],
  'site.privacy.group.hosting': ['logDays'],
  'site.privacy.group.writingToUs': ['threadDays'],
  'site.privacy.whereItIsKept.host': ['hostName', 'hostCountry', 'hostPlace'],
  'site.privacy.whereItIsKept.email': ['emailCompany', 'emailCountry'],
  'site.privacy.whereItIsKept.emailKeeps': ['emailDays', 'emailPlace'],
  'site.privacy.whereItIsKept.mailbox': ['contactAddress', 'mailboxProvider', 'mailboxCountry'],
  'site.privacy.whoCanSee.who': ['responsibleName'],
  'site.privacy.whoCanSee.what': ['emailDays'],
  'site.privacy.deleting.record': ['responsibleName'],
  'site.privacy.yourChoices.delete': ['accountPage'],
  'site.privacy.yourChoices.when': ['requestAnswerDays'],
  'site.privacy.complaints.toUs': ['contactAddress', 'responsibleName', 'complaintDays'],
  'site.privacy.age.rule': ['minimumAge'],
  'site.privacy.changes.notice': ['changeNoticeDays'],
  'site.privacy.everyRecord.personal': ['responsibleName'],
  'site.privacy.everyRecord.why': ['purposes'],
  'site.privacy.place.ownNotes': ['responsibleName'],
  'site.privacy.item.sessions.holds': ['idleDays', 'maxDays', 'endedDays'],
  'site.privacy.item.pendingCodes.holds': ['codeMinutes'],
  'site.privacy.item.invitations.holds': ['usableDays', 'keptDays'],
  'site.privacy.item.accountEvents.holds': ['eventDays'],
  'site.privacy.item.closedAccountRecord.holds': ['closedDays'],
  'site.privacy.item.sentEmails.holds': ['emailDays'],
  'site.privacy.item.doNotSendList.holds': ['listed'],
  'site.privacy.item.serverLogs.holds': ['responsibleName', 'logDays'],
  'site.privacy.item.databaseLog.holds': ['kept'],
  'site.privacy.item.hostNetworkRecords.holds': ['kept'],
  'site.privacy.item.hostConsole.holds': ['responsibleName', 'kept'],
  'site.privacy.item.contactMessages.holds': ['threadDays'],
  'site.privacy.item.requestList.holds': ['addressDays', 'lineDays'],
  'site.privacy.item.sessionCookie.holds': ['idleDays', 'maxDays'],
  'site.privacy.kept.for': ['period'],
  'site.privacy.period.days.many': ['amount'],
  'site.privacy.period.hours.many': ['amount'],
  'site.privacy.period.minutes.many': ['amount'],
  'site.privacy.period.workingDays.many': ['amount'],
  'site.privacy.placeName.cityAndCountry': ['city', 'country'],
  'site.privacy.ifYouDidNotJoin.joining': ['emailDays'],
  'site.privacy.ifYouDidNotJoin.writing': ['contactAddress', 'threadDays'],
  'site.privacy.outcome.removedAtOnce': ['items'],
  'site.privacy.outcome.removedExceptTheRecordOfDeletion': ['items'],
  'site.privacy.outcome.createdAndKeptForItsPeriod': ['items'],
  'site.privacy.outcome.staysUnlinkedForItsPeriod': ['items'],
  'site.privacy.outcome.staysForItsPeriod': ['items'],
  'site.privacy.outcome.stopsWorkingAtOnce': ['items'],
  'site.privacy.outcome.holdsNothingAboutYou': ['items'],
  'site.privacy.companies.emailDoNotSend': ['listed'],
  'site.privacy.companies.protected': ['responsibleName'],
  'site.privacy.companies.dns': ['dnsCompany', 'lookupDays'],
  'site.privacy.companies.codeHost': ['codeHost'],
  'site.privacy.companies.aiTool': ['responsibleName'],
  'site.privacy.takeover.after': ['closedDays'],
  'site.terms.whoWeAre.who': ['responsibleName', 'responsibleCity'],
  'site.terms.whoWeAre.accepting': ['accountPage'],
  'site.terms.whoWeAre.contact': ['contactAddress'],
  'site.terms.whatThisIs.name': ['responsibleName'],
  'site.terms.whoCanJoin.who': ['minimumAge'],
  'site.terms.suspending.when': ['membershipEndNoticeDays', 'contactAddress'],
  'site.terms.leaving.how': ['accountPage'],
  'site.terms.pilotEnds.notice': ['pilotEndNoticeDays'],
  'site.terms.companyTakesOver.handover': ['responsibleName', 'handoverNoticeDays'],
  'site.terms.changes.notice': ['changeNoticeDays'],
};

/** A value for every placeholder name, as a screen or an email would supply it. */
export const sampleValues: Readonly<Record<string, string | number>> = {
  email: 'asha@example.com',
  contactAddress: 'help@example.com',
  days: 180,
  emailDays: 30,
  minutes: 10,
  date: '1 December 2026',
  version: '2026-12-01',
  code: '012345',

  // What the renderer of the two documents supplies.
  emailCountry: 'the United States',
  responsibleName: 'Asha Example',
  responsibleCity: 'Example City',
  accountPage: 'Your account',
  purposes: 'to answer you',
  items: 'your account',
  listed: 'until we remove it',
  kept: 'Kept for 7 days.',
  period: 'for 7 days',
  hostCity: 'Bangalore',
  lookupDays: 31,
  addressDays: 14,
  lineDays: 180,
  requestAnswerDays: 30,
  membershipEndNoticeDays: 14,
  amount: 7,
  city: 'Bangalore',
  country: 'India',
  hostName: 'Example Hosting',
  hostCountry: 'the United States',
  hostPlace: 'Bangalore, India',
  emailCompany: 'Example Mail',
  emailPlace: 'the United States',
  dnsCompany: 'Example Names',
  codeHost: 'Example Code',
  mailboxProvider: 'Example Mailbox',
  mailboxCountry: 'India',
  mailboxPlace: 'India',
  idleDays: 90,
  maxDays: 180,
  endedDays: 30,
  codeMinutes: 10,
  usableDays: 14,
  keptDays: 30,
  eventDays: 90,
  closedDays: 180,
  logDays: 180,
  threadDays: 90,
  complaintDays: 30,
  minimumAge: 18,
  changeNoticeDays: 14,
  handoverNoticeDays: 30,
  pilotEndNoticeDays: 30,
};

/** The placeholder names written in a message, apart from the product name. */
export function placeholdersIn(message: string): string[] {
  const names = [...message.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map((match) => match[1] ?? '');
  return [...new Set(names)].filter((name) => name !== 'productName');
}
