import { describe, expect, it } from 'vitest';

import type { MessageKey } from '../src/index.ts';
import { createTranslator, en } from '../src/index.ts';
import { messagePlaceholders, placeholdersIn, sampleValues } from './placeholders.ts';

// The wording for signing in, signing up, the account and deleting it, and
// for the two emails. The screens and the emails are built against these
// keys, so the lists below are the keys they can rely on.

const { t } = createTranslator('en');
// The same wording under a name a deployment might be given. It is made up:
// the checks that a line holds "no product name" must hold for whatever name
// a build supplies, not only for the catalogue's own.
const ANOTHER_NAME = 'Example Name';
const underAnotherName = createTranslator('en', undefined, { productName: ANOTHER_NAME });
const keys = Object.keys(en) as MessageKey[];
const say = (key: MessageKey) => t(key, sampleValues);

const screens = {
  'more than one screen': [
    'member.email.label',
    'member.email.advice',
    'member.email.invalid',
    'member.contact.address',
    'member.contact.replyTime.one',
    'member.contact.replyTime.many',
    'member.documents.terms',
    'member.documents.privacyNotice',
    'member.documents.cannotOpen',
    'member.form.sending',
    'member.error.tooManyRequests.one',
    'member.error.tooManyRequests.many',
    'member.error.tooManyRequests.later',
    'member.error.unexpected',
  ],
  home: ['member.home.signedInAs', 'member.home.account'],
  invitation: [
    'member.invitation.title',
    'member.invitation.body',
    'member.invitation.codeLabel',
    'member.invitation.codeMissing',
    'member.invitation.submit',
    'member.invitation.checking',
    'member.invitation.notValid.title',
    'member.invitation.notValid.body',
    'member.invitation.signIn',
  ],
  'sign-up': [
    'member.signUp.title',
    'member.signUp.intro',
    'member.signUp.notice.title',
    'member.signUp.notice.who',
    'member.signUp.notice.collected',
    'member.signUp.notice.use',
    'member.signUp.notice.delivery',
    'member.signUp.notice.withdraw',
    'member.signUp.notice.contact',
    'member.signUp.notice.complain',
    'member.signUp.age.label',
    'member.signUp.age.missing',
    'member.signUp.emailUse.label',
    'member.signUp.emailUse.missing',
    'member.signUp.terms.label',
    'member.signUp.terms.missing',
    'member.signUp.submit',
    'member.signUp.outOfDate',
    'member.signUp.unavailable',
    'member.signUp.signIn',
  ],
  'sign-in': [
    'member.signIn.title',
    'member.signIn.intro',
    'member.signIn.submit',
    'member.signIn.again',
    'member.signIn.invitationNote',
    'member.signIn.invitation',
  ],
  'code entry': [
    'member.code.title',
    'member.code.body',
    'member.code.validity',
    'member.code.label',
    'member.code.invalid',
    'member.code.submit',
    'member.code.notAccepted',
    'member.code.expired',
    'member.code.sendAgain',
    'member.code.sentAgain',
    'member.code.noEmail',
    'member.code.changeEmail',
  ],
  account: [
    'member.account.title',
    'member.account.email',
    'member.account.joined',
    'member.account.agreements.title',
    'member.account.agreements.age18OrOver',
    'member.account.agreements.emailUse',
    'member.account.agreements.terms',
    'member.account.agreements.when',
    'member.account.agreements.whenDraft',
    'member.account.contact',
    'member.account.signOut',
    'member.account.delete',
    'member.account.home',
  ],
  'delete account': [
    'member.deleteAccount.title',
    'member.deleteAccount.removed',
    'member.deleteAccount.kept',
    'member.deleteAccount.why',
    'member.deleteAccount.copies',
    'member.deleteAccount.cannotUndo',
    'member.deleteAccount.confirmation',
    'member.deleteAccount.sendCode',
    'member.deleteAccount.cancel',
    'member.deleteAccount.code.title',
    'member.deleteAccount.code.body',
    'member.deleteAccount.code.sentAgain',
    'member.deleteAccount.code.submit',
    'member.deleteAccount.done.title',
    'member.deleteAccount.done.body',
    'member.deleteAccount.done.action',
  ],
} as const satisfies Record<string, readonly MessageKey[]>;

const emails = {
  'sign-in': [
    'email.signIn.subject',
    'email.signIn.opening',
    'email.signIn.validity',
    'email.signIn.neverShare',
    'email.signIn.code',
    'email.signIn.notRequested',
  ],
  'delete account': [
    'email.deleteAccount.subject',
    'email.deleteAccount.opening',
    'email.deleteAccount.validity',
    'email.deleteAccount.neverShare',
    'email.deleteAccount.code',
    'email.deleteAccount.notRequested',
  ],
  'the end of every email': [
    'email.contact.address',
    'email.contact.replyTime.one',
    'email.contact.replyTime.many',
  ],
} as const satisfies Record<string, readonly MessageKey[]>;

const screenKeys: readonly MessageKey[] = Object.values(screens).flat();
const emailKeys: readonly MessageKey[] = Object.values(emails).flat();

describe('wording for sign-in, the account and the emails', () => {
  it.each([...screenKeys, ...emailKeys])('has English wording for %s', (key) => {
    expect(keys).toContain(key);
    const message = say(key);
    expect(message.trim()).not.toBe('');
    expect(message).not.toMatch(/[{}]/);
  });

  it('lists every email entry, and every member entry added for these screens', () => {
    expect(keys.filter((key) => key.startsWith('email.')).sort()).toEqual([...emailKeys].sort());

    const before = [
      'member.home.title',
      'member.home.body',
      'member.loading.label',
      'member.cannotConnect.title',
      'member.cannotConnect.body',
      'member.cannotConnect.retry',
      'member.updateRequired.title',
      'member.updateRequired.body',
      'member.updateRequired.action.android',
      'member.updateRequired.action.ios',
    ];
    // Added later, with profiles (add-member-profiles): its screens and the
    // links to them, held by the member app's own tests.
    const profiles = (key: string) =>
      /^member\.(profile|members|memberProfile)\./.test(key) ||
      [
        'member.home.profile',
        'member.home.members',
        'member.account.profile',
        'member.account.agreements.profileShownToMembers',
        'member.account.agreements.profileWhen',
      ].includes(key);
    const added = keys.filter(
      (key) => key.startsWith('member.') && !before.includes(key) && !profiles(key),
    );
    expect(added.sort()).toEqual([...screenKeys].sort());
  });

  it('names no key twice', () => {
    const all = [...screenKeys, ...emailKeys];
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('the emails', () => {
  const subjects = keys.filter((key) => key.endsWith('.subject'));

  it('have a subject each', () => {
    expect(subjects.sort()).toEqual(['email.deleteAccount.subject', 'email.signIn.subject']);
  });

  it.each(['email.signIn.subject', 'email.deleteAccount.subject'] as const)(
    '%s is neutral: no code, no placeholder of any kind, no product name',
    (key) => {
      expect(placeholdersIn(en[key])).toEqual([]);
      expect(en[key]).not.toMatch(/[{}]/);
      expect(en[key]).not.toMatch(/\d/);
      expect(t(key, { code: '012345' })).not.toContain('012345');
      expect(t(key)).not.toContain(en['product.name']);
      expect(underAnotherName.t(key)).not.toContain(ANOTHER_NAME);
      expect(messagePlaceholders[key]).toBeUndefined();
    },
  );

  it.each(['email.signIn.opening', 'email.deleteAccount.opening'] as const)(
    '%s, the first line of the body, is neutral: no code, no placeholder of any kind, no product name',
    (key) => {
      expect(en[key]).toBe('Here is the code you asked for.');
      expect(placeholdersIn(en[key])).toEqual([]);
      expect(en[key]).not.toMatch(/[{}]/);
      expect(en[key]).not.toMatch(/\d/);
      expect(t(key, { code: '012345' })).not.toContain('012345');
      expect(t(key)).not.toContain(en['product.name']);
      expect(underAnotherName.t(key)).not.toContain(ANOTHER_NAME);
      expect(messagePlaceholders[key]).toBeUndefined();
    },
  );

  // What comes before the line with the code, in the order it is sent. A
  // locked phone shows about 50 to 140 characters of a message, and the email
  // service's list of sent emails shows its start too.
  const beforeTheCode = (email: 'signIn' | 'deleteAccount') =>
    [`email.${email}.opening`, `email.${email}.validity`, `email.${email}.neverShare`] as const;

  it('do not say in a subject, or anywhere before the code, what the product is for', () => {
    const purpose =
      `${en['site.landing.description']} ${en['site.landing.audience']}`.toLowerCase();
    const telling = ['community', 'exit', 'retire', 'employ', 'member', 'verified'];
    for (const word of ['community', 'exit']) expect(purpose).toContain(word);
    for (const key of [
      ...subjects,
      ...beforeTheCode('signIn'),
      ...beforeTheCode('deleteAccount'),
    ] as const) {
      for (const word of telling) expect(en[key].toLowerCase(), key).not.toContain(word);
      // Nor what the code is for: signing in, or deleting an account.
      expect(en[key].toLowerCase(), key).not.toMatch(/delet|account/);
    }
  });

  it.each(['signIn', 'deleteAccount'] as const)(
    'put neither the code nor the product name in anything before the code (%s)',
    (email) => {
      for (const key of beforeTheCode(email)) {
        // Not as a value the email passes in, and not as the name the lookup fills in.
        expect(placeholdersIn(en[key]), key).not.toContain('code');
        expect(en[key], key).not.toContain('productName');
        expect(messagePlaceholders[key] ?? [], key).not.toContain('code');
        const said = t(key, { ...sampleValues, code: '012345' });
        expect(said, key).not.toContain('012345');
        expect(said.toLowerCase(), key).not.toContain(en['product.name'].toLowerCase());
        // Nor the name a deployment runs under, which is not the catalogue's.
        expect(
          underAnotherName.t(key, { ...sampleValues, code: '012345' }).toLowerCase(),
          key,
        ).not.toContain(ANOTHER_NAME.toLowerCase());
        // No run of digits that could be taken for a code.
        expect(said, key).not.toMatch(/\d{3,}/);
      }
    },
  );

  it.each(['signIn', 'deleteAccount'] as const)(
    'say more than 150 characters before the code, so that a lock screen cannot reach it (%s)',
    (email) => {
      // The shortest it can be: a one-digit number of minutes, and the
      // paragraphs run together with one space, as a preview shows them.
      const before = beforeTheCode(email)
        .map((key) => t(key, { ...sampleValues, minutes: 9 }))
        .join(' ');
      expect(`${before} `.length).toBeGreaterThanOrEqual(150);
    },
  );

  it.each(['signIn', 'deleteAccount'] as const)(
    'state how long the code is valid, never to share it, the code, and what to do if it was not requested (%s)',
    (email) => {
      expect(t(`email.${email}.validity`, { minutes: 10 })).toContain('10 minutes');
      // To nobody, and not to us either: said without naming the product,
      // because it comes before the code.
      expect(en[`email.${email}.neverShare`]).toBe(
        'Do not give this code to anyone, not even to someone who says they are from us. We will never ask you for it.',
      );
      expect(t(`email.${email}.code`, { code: '012345' })).toContain('012345');
      // The line with the code ends with it: nothing follows that could be copied along.
      expect(t(`email.${email}.code`, { code: '012345' })).toMatch(/ 012345$/);
      expect(say(`email.${email}.notRequested`)).toMatch(/^If you did not ask/);
    },
  );

  it('carry the code in the body only', () => {
    const withCode = keys.filter((key) => placeholdersIn(en[key]).includes('code'));
    expect(withCode.sort()).toEqual(['email.deleteAccount.code', 'email.signIn.code']);
  });

  it('word the deletion email for deletion, not for signing in', () => {
    expect(say('email.deleteAccount.code')).toContain('deleting your');
    expect(say('email.deleteAccount.code')).not.toContain('signing in');
    expect(say('email.signIn.code')).toContain('signing in');
    expect(en['email.deleteAccount.subject']).not.toBe(en['email.signIn.subject']);
  });

  it('end with the contact address and how soon a reply can be expected', () => {
    expect(t('email.contact.address', { contactAddress: 'help@example.com' })).toContain(
      'help@example.com',
    );
    expect(say('email.contact.replyTime.one')).toContain('1 working day');
    expect(t('email.contact.replyTime.many', { days: 3 })).toContain('3 working days');
  });

  it('contain no link and no image: an address, the code and plain words only', () => {
    for (const key of emailKeys) {
      expect(en[key], key).not.toMatch(/https?:|www\.|<img|<a\s|\]\(/i);
    }
  });
});

describe('what the screens must say', () => {
  it('advises a personal address wherever an email address is asked for, and says why', () => {
    const advice = say('member.email.advice');
    expect(advice).toContain('personal email address');
    expect(advice).toContain('employer');
  });

  it('shows the contact address and the reply time to a person who is signed out', () => {
    expect(t('member.contact.address', { contactAddress: 'help@example.com' })).toContain(
      'help@example.com',
    );
    expect(say('member.contact.replyTime.one')).toContain('1 working day');
    expect(t('member.contact.replyTime.many', { days: 2 })).toContain('2 working days');
  });

  it('gives the short notice: what is kept, why, how to withdraw, the contact and how to complain', () => {
    expect(say('member.signUp.notice.collected')).toContain('email address');
    expect(say('member.signUp.notice.use')).toContain('sign-in codes');
    expect(say('member.signUp.notice.withdraw')).toContain('Delete your account');
    expect(t('member.signUp.notice.contact', { contactAddress: 'help@example.com' })).toContain(
      'help@example.com',
    );
    expect(say('member.signUp.notice.complain')).toContain('complain');
    expect(say('member.documents.privacyNotice')).toContain('privacy notice');
  });

  it('says in the notice everything that is kept, not only the address', () => {
    const collected = say('member.signUp.notice.collected');
    for (const kept of [
      'what you agree to',
      'the times you sign in',
      'last used',
      'the website or the app',
      'changes to your account',
    ]) {
      expect(collected).toContain(kept);
    }
    // The counts kept to stop misuse, and for how long.
    const use = say('member.signUp.notice.use');
    expect(use).toContain('count sign-in attempts for up to a day');
    expect(use).toContain('coded form of your email address and internet address');
    // Never called anonymous: a coded form of an address is still about a person.
    expect(`${collected} ${use}`.toLowerCase()).not.toMatch(/anonym/);
  });

  it('says who runs the service before anything else, by a name the build supplies', () => {
    // The sentence a person agrees to names a product, not a person; the
    // privacy review of 2026-11-30 asked that the notice open with who it
    // is. The name is a setting of the build and is written nowhere here.
    expect(en['member.signUp.notice.who']).toBe(
      '{productName} is run by one person, {responsibleName}.',
    );
    expect(t('member.signUp.notice.who', { responsibleName: 'Asha Example Person' })).toBe(
      `${en['product.name']} is run by one person, Asha Example Person.`,
    );
    // It is the first entry of the notice after its title.
    const notice = keys.filter((key) => key.startsWith('member.signUp.notice.'));
    expect(notice.slice(0, 2)).toEqual(['member.signUp.notice.title', 'member.signUp.notice.who']);
  });

  it('says which country the company that delivers the emails is in, what it receives, and how long it keeps each one', () => {
    // The fact an invited person would least expect (the founder's decision
    // of 2026-11-30), with what the company is given (the privacy review of
    // the text). Neither the country nor the number is written in the
    // entry: the screen passes both, from the contract.
    expect(en['member.signUp.notice.delivery']).toBe(
      'A company in {emailCountry} delivers our emails. It receives your email address and keeps each email for up to {emailDays} days.',
    );
    expect(en['member.signUp.notice.delivery']).not.toMatch(/\d/);
    expect(
      t('member.signUp.notice.delivery', { emailCountry: t('country.US'), emailDays: 30 }),
    ).toBe(
      'A company in the United States delivers our emails. It receives your email address and keeps each email for up to 30 days.',
    );
    // The company is not named here: which one it is belongs to the full notice.
    expect(en['member.signUp.notice.delivery'].toLowerCase()).not.toContain('resend');
  });

  it('does not read as if deleting the account removes everything: it says a record is kept, and for how long', () => {
    const withdraw = t('member.signUp.notice.withdraw', { days: 180 });
    expect(withdraw).toContain('we keep a small record for up to 180 days and then delete it');
    expect(withdraw).toContain('The delete page says what it holds');
  });

  it('names the account page in the notice by the title that page really has', () => {
    expect(say('member.signUp.notice.withdraw')).toContain(
      `from the ${say('member.account.title')} page`,
    );
    expect(say('member.home.account')).toBe(say('member.account.title'));
  });

  it('asks for consent to everything the address is used for: the account, signing in and essential messages', () => {
    for (const key of [
      'member.signUp.emailUse.label',
      'member.account.agreements.emailUse',
    ] as const) {
      const message = say(key);
      expect(message, key).toMatch(/to create (my|your) account/);
      expect(message, key).toMatch(/to sign (me|you) in/);
      expect(message, key).toMatch(/to send (me|you) essential messages about (my|your) account/);
    }
    // The notice says the same of the address, in the same words.
    expect(say('member.signUp.notice.use')).toContain('essential messages about your account');
  });

  it('tells a signed-in person how to reach us and how to ask for a copy of what we hold', () => {
    const contact = t('member.account.contact', { contactAddress: 'help@example.com' });
    expect(contact).toBe(
      'To get a copy of what we hold about you, or to ask a question, write to us at help@example.com.',
    );
  });

  it('has three separate boxes, and names each one that is missing', () => {
    expect(say('member.signUp.age.label')).toContain('18');
    expect(say('member.signUp.emailUse.label')).toContain('email address');
    expect(say('member.signUp.terms.label')).toContain('terms');
    // Accepting the terms is not consent to data use, and the boxes say different things.
    expect(say('member.signUp.terms.label')).not.toContain('email');
    const missing = [
      say('member.signUp.age.missing'),
      say('member.signUp.emailUse.missing'),
      say('member.signUp.terms.missing'),
    ];
    expect(new Set(missing).size).toBe(3);
    for (const message of missing) expect(message).toMatch(/^Tick this box/);
  });

  it('says one thing for a code that did not work, whatever the reason', () => {
    const notAccepted = keys.filter((key) => /notAccepted/.test(key));
    expect(notAccepted).toEqual(['member.code.notAccepted']);
    const message = say('member.code.notAccepted');
    expect(message).toContain('did not work');
    for (const reason of ['expired', 'wrong', 'used', 'too many']) {
      expect(message.toLowerCase()).not.toContain(reason);
    }
  });

  it('says a code has expired, and offers a new one, when the app’s own timer ends', () => {
    expect(say('member.code.expired')).toContain('expired');
    expect(say('member.code.expired')).toContain('new code');
    expect(say('member.code.sendAgain')).toContain('new code');
  });

  it('never says outright that an email was sent to an address that may not be able to sign in', () => {
    for (const key of ['member.code.body', 'member.code.sentAgain'] as const) {
      expect(say(key)).toMatch(/\bIf\b/);
    }
  });

  it('says how long to wait after too many requests, in the singular and the plural', () => {
    expect(say('member.error.tooManyRequests.one')).toContain('1 minute ');
    expect(t('member.error.tooManyRequests.many', { minutes: 42 })).toContain('42 minutes');
    expect(say('member.error.tooManyRequests.later')).not.toMatch(/\d/);
  });

  it('says one thing for an invitation that cannot be used, and offers sign-in', () => {
    const text = `${say('member.invitation.notValid.title')} ${say('member.invitation.notValid.body')}`;
    expect(text).toContain('no longer valid');
    for (const reason of ['expired', 'revoked', 'already been used', 'unknown']) {
      expect(text.toLowerCase()).not.toContain(reason);
    }
    expect(say('member.invitation.signIn')).toBe('Sign in');
  });

  it('tells a person whose session ended to sign in again', () => {
    expect(say('member.signIn.again')).toContain('sign in again');
  });

  it('explains deletion before any code is requested: removed, kept, how long, why, and no undo', () => {
    expect(say('member.deleteAccount.removed')).toContain('straight away');
    expect(t('member.deleteAccount.kept', { days: 180 })).toContain('180 days');
    expect(say('member.deleteAccount.kept')).toContain('email address');
    // Both reasons for keeping the record: what it is evidence of first, the
    // rule that may apply second, and that it is not yet certain it applies.
    const why = say('member.deleteAccount.why');
    expect(why).toContain('for two reasons');
    expect(why).toContain('First, it lets us show what you agreed to');
    expect(why).toContain('Second, Indian rules for online services can require');
    expect(why).toContain('We are not yet sure that rule applies to us');
    const inOrder = [
      'First, it lets us show what you agreed to',
      'Second, Indian rules for online services can require',
      'We are not yet sure that rule applies to us',
    ].map((sentence) => why.indexOf(sentence));
    expect(inOrder).toEqual([...inOrder].sort((a, b) => a - b));
    expect(inOrder.every((position) => position > 0)).toBe(true);
    expect(why).not.toMatch(/\bmust\b|\bthe law requires\b|\bwe are required\b/i);
    expect(say('member.deleteAccount.cannotUndo')).toContain('cannot be undone');
    // Coming back means a new account. It does not claim the two are unlinked:
    // both would carry the same address while the record is kept.
    expect(say('member.deleteAccount.cannotUndo')).toContain(
      'you would start again with a new account',
    );
    expect(say('member.deleteAccount.cannotUndo')).not.toContain('no link');
    expect(t('member.deleteAccount.done.body', { days: 180 })).toContain('180 days');
  });

  it('says on the delete screen what deletion cannot remove at once: backup copies and the email service’s records', () => {
    expect(en['member.deleteAccount.copies']).toBe(
      'Backup copies of our database are overwritten within about a week, and the company that delivers our emails keeps its record of emails sent to you for up to {emailDays} days.',
    );
    expect(t('member.deleteAccount.copies', { emailDays: 30 })).toContain('for up to 30 days.');
    // The number is passed in, from the contract: it is written nowhere in the catalogue.
    expect(placeholdersIn(en['member.deleteAccount.copies'])).toEqual(['emailDays']);
    expect(en['member.deleteAccount.copies']).not.toMatch(/\d/);
    // The company is not named: which one it is belongs to the privacy notice.
    expect(en['member.deleteAccount.copies'].toLowerCase()).not.toContain('resend');
  });

  it('shows the account: the address, the date of joining and each agreement with its date', () => {
    expect(t('member.home.signedInAs', { email: 'asha@example.com' })).toContain(
      'asha@example.com',
    );
    expect(t('member.account.joined', { date: '1 December 2026' })).toContain('1 December 2026');
    expect(
      t('member.account.agreements.when', { date: '1 December 2026', version: '2026-12-01' }),
    ).toBe('On 1 December 2026. Version 2026-12-01.');
  });
});
