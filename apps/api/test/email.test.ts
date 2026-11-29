import { errorResponseSchema, routes } from '@app/contract';
import { createTranslator, en } from '@app/i18n';
import { describe, expect, it } from 'vitest';

import {
  createDevelopmentEmailSender,
  deleteAccountEmail,
  DEVELOPMENT_EMAIL_EVENT,
  signInEmail,
} from '../src/modules/sign-in/index.ts';
import { createTestApp, createTestEmailSender, TEST_CONTACT, webClient } from './support/app.ts';

const CODE = '048213';
const TO = 'asha@example.com';
const { t } = createTranslator('en');
const productName = en['product.name'];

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
    expect(signInEmail(TO, '999999', TEST_CONTACT).text.split('\n')[0]).toBe(firstLine);
    // The line with the code is the second paragraph, and the first to name the product.
    expect(email.text.indexOf(CODE)).toBeGreaterThan(firstLine.length);
    expect(email.text.indexOf(productName)).toBeGreaterThan(firstLine.length);
  });

  it('states the code, that it works for 10 minutes, never to share it, and what to do if it was not asked for', () => {
    expect(paragraphs[1]).toContain(CODE);
    expect(paragraphs[2]).toContain('10 minutes');
    expect(paragraphs[3]).toMatch(/Nobody from .+ will ever ask you for this code/);
    expect(paragraphs[3]).toContain('Do not give it to anyone');
    expect(paragraphs[4]).toContain('If you did not ask for this code');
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
    expect(signInEmail(TO, '999999', TEST_CONTACT).subject).toBe(email.subject);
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
      t('email.signIn.code', { code: CODE }),
      t('email.signIn.validity', { minutes: 10 }),
      t('email.signIn.neverShare'),
      t('email.signIn.notRequested'),
      t('email.contact.address', { contactAddress: 'help@example.com' }),
      t('email.contact.replyTime.many', { days: 3 }),
    ]);
  });

  it('contains the code once, and no other number that could be mistaken for it', () => {
    expect(email.text.match(/\b\d{6}\b/g)).toEqual([CODE]);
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

  it('has wording of its own, which says the code deletes the account', () => {
    expect(paragraphs[1]).toContain('deleting your');
    expect(paragraphs[1]).toContain(CODE);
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
      t('email.deleteAccount.code', { code: CODE }),
      t('email.deleteAccount.validity', { minutes: 10 }),
      t('email.deleteAccount.neverShare'),
      t('email.deleteAccount.notRequested'),
      t('email.contact.address', { contactAddress: 'help@example.com' }),
      t('email.contact.replyTime.many', { days: 3 }),
    ]);
    expect(email.text).not.toMatch(/https?:\/\//i);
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
    await sender.send(signInEmail(TO, '111111', TEST_CONTACT));
    await sender.send(deleteAccountEmail(TO, '222222', TEST_CONTACT));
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
