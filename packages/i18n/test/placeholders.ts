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
};

/** The placeholder names written in a message, apart from the product name. */
export function placeholdersIn(message: string): string[] {
  const names = [...message.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map((match) => match[1] ?? '');
  return [...new Set(names)].filter((name) => name !== 'productName');
}
