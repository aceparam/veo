import { errorResponseSchema, routes, SIGN_IN_CODE_LENGTH } from '@app/contract';
import { createTranslator, en } from '@app/i18n';
import { describe, expect, it } from 'vitest';

import {
  createDevelopmentEmailSender,
  createEmailWording,
  DEVELOPMENT_EMAIL_EVENT,
} from '../src/modules/sign-in/index.ts';
import { createTestApp, createTestEmailSender, TEST_CONTACT, webClient } from './support/app.ts';
import { codeNumbers } from './support/codes.ts';

// Codes of the length the service issues, read from the contract so that the
// checks below follow it. A leading zero, which must be kept.
const CODE = '0482137561'.slice(0, SIGN_IN_CODE_LENGTH);
const OTHER = '9'.repeat(SIGN_IN_CODE_LENGTH);
if (CODE.length !== SIGN_IN_CODE_LENGTH) throw new Error('CODE is shorter than a code');
const TO = 'asha@example.com';
const { t } = createTranslator('en');
const productName = en['product.name'];
// The emails as a service sends them that was given no name of its own, as
// on a developer's machine: under the message catalogue's name.
const { signInEmail, deleteAccountEmail } = createEmailWording();
// And under a name a deployment gives in PRODUCT_NAME. It is made up.
const SUPPLIED_NAME = 'Example Name';
const supplied = createEmailWording(SUPPLIED_NAME);

describe('the email carrying a code to sign in', () => {
  const email = signInEmail(TO, CODE, TEST_CONTACT);
  const paragraphs = email.text.split('\n\n');

  it('goes to the address it was asked for', () => {
    expect(email.to).toBe(TO);
  });

  it('opens with a line that gives nothing away: the code and the product’s name come after it', () => {
    expect(paragraphs[0]).toBe('Here is the code you asked for.');
    expect(email.text.startsWith('Here is the code you asked for.\n\n')).toBe(true);
    const firstLine = email.text.split('\n')[0] ?? '';
    expect(firstLine).not.toContain(CODE);
    expect(firstLine).not.toMatch(/\d/);
    expect(firstLine).not.toContain(productName);
    // It is the same whatever the code, so the code cannot be in it.
    expect(signInEmail(TO, OTHER, TEST_CONTACT).text.split('\n')[0]).toBe(firstLine);
  });

  it('says how long the code works and never to share it, then the code, then what to do if it was not asked for', () => {
    expect(paragraphs[1]).toBe('It works for 10 minutes and can be used once.');
    expect(paragraphs[2]).toBe(
      'Do not give this code to anyone, not even to someone who says they are from us. We will never ask you for it.',
    );
    // The line with the code is the fourth paragraph, the first to name the
    // product, and ends with the code.
    expect(paragraphs[3]).toBe(`Your code for signing in to ${productName} is ${CODE}`);
    expect(paragraphs[4]).toContain('If you did not ask for this code');
    expect(paragraphs.findIndex((paragraph) => paragraph.includes(CODE))).toBe(3);
    expect(paragraphs.findIndex((paragraph) => paragraph.includes(productName))).toBe(3);
  });

  it('ends with the contact address and how soon a reply can be expected', () => {
    expect(paragraphs[5]).toContain('help@example.com');
    expect(paragraphs[6]).toBe('We reply within 3 working days.');
    expect(signInEmail(TO, CODE, { email: 'help@example.com', replyDays: 1 }).text).toContain(
      'We reply within 1 working day.',
    );
  });

  it('has a subject that holds neither the code nor the product nor what the product is for', () => {
    expect(email.subject).toBe('Your sign-in code');
    expect(email.subject).not.toContain(CODE);
    expect(email.subject).not.toMatch(/\d/);
    expect(email.subject).not.toContain(productName);
    expect(email.subject.toLowerCase()).not.toMatch(/employ|alumni|colleague|company|member/);
  });

  it('has the same subject whatever the code, so the code cannot be in it', () => {
    expect(signInEmail(TO, OTHER, TEST_CONTACT).subject).toBe(email.subject);
  });

  it('is plain text with no tracking image and no link', () => {
    expect(Object.keys(email).sort()).toEqual(['subject', 'text', 'to']);
    expect(email.text).not.toMatch(/<[a-z!/]/i);
    expect(email.text).not.toMatch(/https?:\/\//i);
    expect(email.text).not.toMatch(/\bwww\./i);
    expect(email.text.toLowerCase()).not.toContain('img');
  });

  it('takes every sentence from the message catalogue', () => {
    expect(email.subject).toBe(t('email.signIn.subject'));
    expect(paragraphs).toEqual([
      t('email.signIn.opening'),
      t('email.signIn.validity', { minutes: 10 }),
      t('email.signIn.neverShare'),
      t('email.signIn.code', { code: CODE }),
      t('email.signIn.notRequested'),
      t('email.contact.address', { contactAddress: 'help@example.com' }),
      t('email.contact.replyTime.many', { days: 3 }),
    ]);
  });

  it('contains the code once, and no other number that could be mistaken for it', () => {
    expect(email.text.match(codeNumbers())).toEqual([CODE]);
    expect(email.text.match(/\d{3,}/g)).toEqual([CODE]);
  });
});

describe('the email carrying a code to delete an account', () => {
  const email = deleteAccountEmail(TO, CODE, TEST_CONTACT);
  const paragraphs = email.text.split('\n\n');

  it('opens with the same neutral line, which does not say what the code is for', () => {
    expect(paragraphs[0]).toBe('Here is the code you asked for.');
    const firstLine = email.text.split('\n')[0] ?? '';
    expect(firstLine).not.toContain(CODE);
    expect(firstLine).not.toMatch(/\d/);
    expect(firstLine).not.toContain(productName);
    expect(firstLine.toLowerCase()).not.toMatch(/delet|account/);
  });

  it('has wording of its own, which says the code deletes the account, on the line with the code and not before', () => {
    expect(paragraphs[3]).toBe(`Your code for deleting your ${productName} account is ${CODE}`);
    expect(paragraphs.slice(0, 3).join(' ').toLowerCase()).not.toMatch(/delet|account/);
    expect(paragraphs[4]).toContain(
      'If you did not ask to delete your account, do not use this code',
    );
    expect(email.text).not.toBe(signInEmail(TO, CODE, TEST_CONTACT).text);
  });

  it('has a neutral subject of its own, without the code', () => {
    expect(email.subject).toBe('Your confirmation code');
    expect(email.subject).not.toBe(signInEmail(TO, CODE, TEST_CONTACT).subject);
    expect(email.subject).not.toMatch(/\d/);
    expect(email.subject).not.toContain(productName);
  });

  it('states the 10 minutes, the warning and the contact address like the other', () => {
    expect(paragraphs).toEqual([
      t('email.deleteAccount.opening'),
      t('email.deleteAccount.validity', { minutes: 10 }),
      t('email.deleteAccount.neverShare'),
      t('email.deleteAccount.code', { code: CODE }),
      t('email.deleteAccount.notRequested'),
      t('email.contact.address', { contactAddress: 'help@example.com' }),
      t('email.contact.replyTime.many', { days: 3 }),
    ]);
    expect(email.text).not.toMatch(/https?:\/\//i);
  });
});

// A phone's lock screen, a notification and the delivery service's own list
// of sent emails show how a message starts: the subject, and about 50 to 140
// characters of the body. Neither the code nor the product's name may be
// there. Both emails are rendered as the service sends them, with a code.
describe.each([
  ['to sign in', 'the catalogue\u2019s own name', signInEmail, en['product.name']],
  ['to delete an account', 'the catalogue\u2019s own name', deleteAccountEmail, en['product.name']],
  ['to sign in', 'a name the deployment gives', supplied.signInEmail, SUPPLIED_NAME],
  [
    'to delete an account',
    'a name the deployment gives',
    supplied.deleteAccountEmail,
    SUPPLIED_NAME,
  ],
] as const)(
  'what a lock screen shows of the email carrying a code %s, under %s',
  (_name, _under, render, productName) => {
    const email = render(TO, CODE, TEST_CONTACT);
    const LOCK_SCREEN = 150;
    // As it is sent, and as a preview shows it: line breaks run together.
    const asSent = email.text;
    const asPreviewed = email.text.replace(/\s+/g, ' ');
    // Words that say what the product is or what the code is for.
    const telling = /communit|exit|retire|employ|alumni|colleague|member|verified|delet|account/;

    it.each([
      ['as it is sent', asSent],
      ['with its line breaks run together, as a preview shows it', asPreviewed],
    ])(
      'holds neither the code nor the product’s name in its first 150 characters, %s',
      (_how, text) => {
        const shown = text.slice(0, LOCK_SCREEN);
        expect(shown).toHaveLength(LOCK_SCREEN);
        expect(shown).not.toContain(CODE);
        expect(shown.toLowerCase()).not.toContain(productName.toLowerCase());
        // No digits that could be part of a code: the only number is the minutes.
        expect(shown.match(/\d+/g)).toEqual(['10']);
        expect(shown.toLowerCase()).not.toMatch(telling);
      },
    );

    it('says at least 150 characters before the line with the code, however it is shown', () => {
      const codeLine = new RegExp(`Your code for [^\\n]* is [0-9]{${SIGN_IN_CODE_LENGTH}}`);
      expect(asSent.search(codeLine)).toBeGreaterThanOrEqual(LOCK_SCREEN);
      expect(asPreviewed.search(codeLine)).toBeGreaterThanOrEqual(LOCK_SCREEN);
      // The product is named on that line and nowhere earlier.
      expect(asSent.toLowerCase().indexOf(productName.toLowerCase())).toBeGreaterThan(
        asSent.search(codeLine),
      );
      expect(asSent.indexOf(CODE)).toBeGreaterThan(asSent.search(codeLine));
    });

    it('opens with the neutral line, then how long the code works, then never to share it, and only then the code', () => {
      const paragraphs = asSent.split('\n\n');
      expect(paragraphs[0]).toBe('Here is the code you asked for.');
      expect(paragraphs[1]).toContain('10 minutes');
      expect(paragraphs[2]).toMatch(/^Do not give this code to anyone, not even to .+ us\./);
      expect(paragraphs[3]).toMatch(new RegExp(` ${CODE}$`));
      // What follows the code is what followed it before.
      expect(paragraphs[4]).toMatch(/^If you did not ask/);
      expect(paragraphs[5]).toBe('Questions? Write to us at help@example.com.');
      expect(paragraphs[6]).toBe('We reply within 3 working days.');
      expect(paragraphs).toHaveLength(7);
    });

    it('is the same before the code whatever the code is, so the code cannot be there', () => {
      const other = render(TO, OTHER, TEST_CONTACT).text;
      expect(other.slice(0, LOCK_SCREEN)).toBe(asSent.slice(0, LOCK_SCREEN));
    });

    it('still has a subject with neither the code nor the product’s name', () => {
      expect(email.subject).not.toContain(CODE);
      expect(email.subject).not.toMatch(/\d/);
      expect(email.subject.toLowerCase()).not.toContain(productName.toLowerCase());
      expect(render(TO, OTHER, TEST_CONTACT).subject).toBe(email.subject);
    });

    it('holds exactly one number of the code’s length, the code: whatever reads the email can find it', () => {
      expect(asSent.match(/\d{6,}/g)).toEqual([CODE]);
      expect(asSent.match(codeNumbers())).toEqual([CODE]);
    });
  },
);

// Design decision 11 of deploy-invite-only-pilot, as the founder settled it:
// a deployment runs under a name of its own, given to the service as the
// setting PRODUCT_NAME, and the emails say that name and no other.
describe('the emails of a service that was given a name of its own', () => {
  it('is a different name from the catalogue\u2019s, or this group would prove nothing', () => {
    expect(SUPPLIED_NAME.toLowerCase()).not.toContain(productName.toLowerCase());
  });

  it.each([
    ['to sign in', supplied.signInEmail, `Your code for signing in to ${SUPPLIED_NAME} is ${CODE}`],
    [
      'to delete an account',
      supplied.deleteAccountEmail,
      `Your code for deleting your ${SUPPLIED_NAME} account is ${CODE}`,
    ],
  ] as const)(
    'name it on the line with the code, %s, and never the catalogue\u2019s name',
    (_name, render, line) => {
      const email = render(TO, CODE, TEST_CONTACT);
      expect(email.text.split('\n\n')[3]).toBe(line);
      expect(`${email.subject}\n${email.text}`.toLowerCase()).not.toContain(
        productName.toLowerCase(),
      );
      expect(email.subject).not.toContain(SUPPLIED_NAME);
    },
  );

  it('are sent under that same name, and under the catalogue\u2019s when none was given', () => {
    expect(supplied.senderName).toBe(SUPPLIED_NAME);
    expect(createEmailWording().senderName).toBe(productName);
    expect(createEmailWording(null).senderName).toBe(productName);
  });

  it('differ from the default emails in the name alone', () => {
    for (const kind of ['signInEmail', 'deleteAccountEmail'] as const) {
      const named = supplied[kind](TO, CODE, TEST_CONTACT);
      const byDefault = createEmailWording()[kind](TO, CODE, TEST_CONTACT);
      expect(named.subject).toBe(byDefault.subject);
      expect(named.text.replaceAll(SUPPLIED_NAME, productName)).toBe(byDefault.text);
    }
  });
});

describe('the development sender', () => {
  it('sends nothing and prints the message as one line a test can read', async () => {
    const lines: string[] = [];
    const sender = createDevelopmentEmailSender((line) => lines.push(line));
    const message = signInEmail(TO, CODE, TEST_CONTACT);
    await sender.send(message);

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('\n');
    expect(JSON.parse(lines[0] ?? '')).toEqual({
      event: DEVELOPMENT_EMAIL_EVENT,
      to: TO,
      subject: message.subject,
      text: message.text,
    });
  });

  it('prints one line per message', async () => {
    const lines: string[] = [];
    const sender = createDevelopmentEmailSender((line) => lines.push(line));
    await sender.send(signInEmail(TO, '1'.repeat(SIGN_IN_CODE_LENGTH), TEST_CONTACT));
    await sender.send(deleteAccountEmail(TO, '2'.repeat(SIGN_IN_CODE_LENGTH), TEST_CONTACT));
    expect(lines.map((line) => (JSON.parse(line) as { subject: string }).subject)).toEqual([
      'Your sign-in code',
      'Your confirmation code',
    ]);
  });
});

describe('the stand-in the tests send through', () => {
  it('keeps what it is asked to send, can refuse and can be slow', async () => {
    const sender = createTestEmailSender();
    await sender.send(signInEmail(TO, CODE, TEST_CONTACT));
    expect(sender.sent).toHaveLength(1);

    sender.failWith(new Error('refused'));
    await expect(sender.send(signInEmail(TO, CODE, TEST_CONTACT))).rejects.toThrow('refused');
    expect(sender.sent).toHaveLength(1);
    sender.failWith(null);

    const release = sender.hold();
    let accepted = false;
    const sending = sender.send(signInEmail(TO, CODE, TEST_CONTACT)).then(() => (accepted = true));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(accepted).toBe(false);
    release();
    await sending;
    expect(sender.sent).toHaveLength(2);
  });
});

describe('reading the messages that were sent', () => {
  it.each([
    '/v1/dev/inbox',
    '/v1/development/emails',
    '/v1/emails',
    '/v1/sign-in/codes',
    '/v1/sign-in/codes/latest',
    '/v1/test/emails',
  ])('is not something any client can do: GET %s is not a route', async (path) => {
    const response = await createTestApp().app.request(path, { headers: webClient });
    expect(response.status).toBe(404);
    expect(errorResponseSchema.parse(await response.json()).code).toBe('not_found');
  });

  it('has no route in the contract', () => {
    for (const route of Object.values(routes)) {
      expect(route.path).not.toMatch(/inbox|email|mail/);
      if (route.path.includes('/codes')) expect(route.method).toBe('POST');
    }
  });
});
