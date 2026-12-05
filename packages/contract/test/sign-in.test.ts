import { describe, expect, it } from 'vitest';

import type { RouteDefinition } from '../src/index.ts';
import {
  acceptedAgreementsSchema,
  accountResponseSchema,
  agreementKinds,
  checkInvitationRequestSchema,
  CLOSED_ACCOUNT_RETENTION_DAYS,
  EMAIL_SERVICE_COUNTRY,
  EMAIL_SERVICE_RETENTION_DAYS,
  configResponseSchema,
  deleteAccountRequestSchema,
  emailAddressSchema,
  emptyResponseSchema,
  routeErrorCodes,
  routeKey,
  routes,
  sessionResponseSchema,
  ACCEPTED_SIGN_IN_CODE_LENGTHS,
  SIGN_IN_CODE_LENGTH,
  SIGN_IN_CODE_MAX_INPUT_LENGTH,
  SIGN_IN_CODE_LIFETIME_MINUTES,
  signInCodeRequestSchema,
  signInCodeSchema,
  verifySignInCodeRequestSchema,
} from '../src/index.ts';

const agreements = { age18OrOver: '2026-12-01', emailUse: '2026-12-01', terms: '2026-12-01' };
const signUp = { invitationCode: 'example-invitation-code', agreements };

const account = {
  email: 'asha@example.com',
  joinedAt: '2026-12-01T09:30:00.000Z',
  agreements: {
    age18OrOver: { version: '2026-12-01', acceptedAt: '2026-12-01T09:30:00.000Z' },
    emailUse: { version: '2026-12-01', acceptedAt: '2026-12-01T09:30:00.000Z' },
    terms: { version: '2026-12-01', acceptedAt: '2026-12-01T09:30:00.000Z' },
  },
};

describe('an email address', () => {
  it('is the same address however it is typed: spaces dropped, capitals lowered', () => {
    expect(emailAddressSchema.parse('  Asha.Rao@Example.COM ')).toBe('asha.rao@example.com');
    expect(emailAddressSchema.parse('asha.rao@example.com')).toBe('asha.rao@example.com');
  });

  it.each([
    'asha@example.com',
    'a.b+tag@mail.example.com',
    'x@example.org',
    'asha.rao+pilot@example.co.in',
    'first.middle.last@example.com',
    'asha_rao-99%work@sub-domain.example.museum',
    '1234567890@example.com',
    'a@b.co',
    'asha@xn--80ak6aa92e.com',
    'asha@123.example.com',
    `${'a'.repeat(242)}@example.com`,
  ])('accepts %s', (email) => {
    expect(emailAddressSchema.safeParse(email).success).toBe(true);
  });

  it('gives back an address made of unaccented small letters, digits and . _ % + - @ only', () => {
    const parsed = emailAddressSchema.parse(' Asha.Rao+Pilot_1%x-y@Mail.Example.CO.IN\n');
    expect(parsed).toBe('asha.rao+pilot_1%x-y@mail.example.co.in');
    expect(parsed).toMatch(/^[a-z0-9._%+-]+@[a-z0-9.-]+$/);
  });

  it.each([
    '',
    'asha',
    'asha@',
    '@example.com',
    'asha@example',
    'asha rao@example.com',
    'asha@exa mple.com',
    'asha@@example.com',
    `${'a'.repeat(250)}@example.com`,
    `${'a'.repeat(243)}@example.com`,
    42,
    null,
    undefined,
  ])('refuses %j, which is not shaped like an address', (email) => {
    expect(emailAddressSchema.safeParse(email).success).toBe(false);
  });

  // Each of these could change who an email is sent to, or what else its
  // header says, if it were ever written into one.
  it.each([
    'a<b>,c;d@x.test',
    'victim@x.com,foo.bar',
    'victim@x.com;other@x.com',
    'asha@example.com,ravi@example.com',
    '"asha rao"@example.com',
    'asha<ravi@example.com>',
    'Asha Rao <asha@example.com>',
    'asha(comment)@example.com',
    'asha@example.com(comment)',
    'asha@[203.0.113.7]',
    'asha@example.com\r\nBcc: ravi@example.com',
    'asha\u0000@example.com',
    'asha\t@example.com',
    'asha@exam\u007fple.com',
    "asha'or'1@example.com",
    'asha!rao@example.com',
    'asha#rao@example.com',
    'asha&rao@example.com',
    'asha/rao@example.com',
    'asha=rao@example.com',
    'asha:rao@example.com',
    'asha\\rao@example.com',
    'asha@exam_ple.com',
    'asha@example.com.',
    'asha@.example.com',
    'asha@example..com',
    'asha@example.c',
    'asha@example.c0m',
    'asha@example.123',
  ])('refuses %j, which holds a character it does not accept or is not a domain', (email) => {
    expect(emailAddressSchema.safeParse(email).success).toBe(false);
  });

  it.each([
    ['an accented letter before the @', 'ashá@example.com'],
    ['an accented letter after the @', 'asha@exämple.com'],
    ['an address in another script', 'आशा@उदाहरण.भारत'],
    ['another script before the @', 'आशा@example.com'],
    ['a full-width letter', 'ａsha@example.com'],
    ['a full-width @', 'asha＠example.com'],
    ['an emoji', 'asha😀@example.com'],
    ['a lone surrogate', 'asha\ud800@example.com'],
    ['a lone surrogate on its own', '\udc00@x.test'],
    ['a no-break space inside', 'asha\u00a0rao@example.com'],
    ['a zero-width space', 'asha\u200b@example.com'],
    ['a letter that only becomes ASCII when lowered: the Kelvin sign', 'as\u212aa@example.com'],
    ['the Kelvin sign after the @', 'asha@example.\u212aom'],
    ['a capital dotted I, which lowers to two characters', 'ash\u0130@example.com'],
    ['a long s', 'a\u017fha@example.com'],
  ])('refuses %s', (_name, email) => {
    expect(emailAddressSchema.safeParse(email).success).toBe(false);
  });

  it('is checked the same way wherever a route takes an address', () => {
    for (const email of ['a<b>,c;d@x.test', 'victim@x.com,foo.bar', 'ashá@example.com']) {
      expect(signInCodeRequestSchema.safeParse({ email }).success).toBe(false);
      expect(signInCodeRequestSchema.safeParse({ email, signUp }).success).toBe(false);
      expect(verifySignInCodeRequestSchema.safeParse({ email, code: '123456' }).success).toBe(
        false,
      );
    }
    expect(signInCodeRequestSchema.safeParse({ email: 'Asha+1@Example.com' }).success).toBe(true);
  });
});

describe('a code sent by email', () => {
  it('has eight digits and is good for ten minutes', () => {
    expect(SIGN_IN_CODE_LENGTH).toBe(8);
    expect(SIGN_IN_CODE_LIFETIME_MINUTES).toBe(10);
    expect(signInCodeSchema.parse('01234567')).toBe('01234567');
    expect(signInCodeSchema.parse(' 01234567 ')).toBe('01234567');
  });

  it.each([
    ['a space in the middle', '0123 4567'],
    ['a hyphen in the middle', '0123-4567'],
    ['spaces between the digits', '0 1 2 3 4 5 6 7'],
    ['hyphens and spaces together', ' 01-23 45-67 '],
  ])('ignores %s', (_name, typed) => {
    expect(signInCodeSchema.parse(typed)).toBe('01234567');
  });

  it('still accepts six digits in a request, for apps built when codes had six', () => {
    expect(signInCodeSchema.parse('012345')).toBe('012345');
    expect(signInCodeSchema.parse('012 345')).toBe('012345');
  });

  it.each([
    '',
    '12345',
    '1234567',
    '123456789',
    '1234567a',
    '１２３４５６７８',
    '١٢٣٤٥٦٧٨',
    '१२३४५६७८',
    '1234\t5678',
    '1234\n5678',
    '1234_5678',
    '1234.5678',
    '1234\u00a05678',
    '      ',
    '------',
    '12345678     -       ',
    '1-2-3-4-5-6-7-8-9-0-1',
    12345678,
    null,
  ])('refuses %j', (code) => {
    expect(signInCodeSchema.safeParse(code).success).toBe(false);
  });

  it('limits the typed text to 20 characters before dropping spaces and hyphens', () => {
    expect(SIGN_IN_CODE_MAX_INPUT_LENGTH).toBe(20);
    const padded = `${' '.repeat(6)}01234567${' '.repeat(6)}`;
    expect(padded).toHaveLength(20);
    expect(signInCodeSchema.parse(padded)).toBe('01234567');
    expect(signInCodeSchema.safeParse(` ${padded}`).success).toBe(false);
    expect(signInCodeSchema.safeParse(`${'1'.repeat(8)}${' '.repeat(10_000)}`).success).toBe(false);
  });

  it('says the accepted lengths, the length issued among them', () => {
    expect(ACCEPTED_SIGN_IN_CODE_LENGTHS).toEqual([6, 8]);
    expect(ACCEPTED_SIGN_IN_CODE_LENGTHS).toContain(SIGN_IN_CODE_LENGTH);
  });

  it('is checked the same way in a request to sign in and in one to delete an account', () => {
    expect(
      verifySignInCodeRequestSchema.parse({ email: 'asha@example.com', code: '0123-4567' }),
    ).toEqual({ email: 'asha@example.com', code: '01234567' });
    expect(deleteAccountRequestSchema.parse({ code: '0123 4567' })).toEqual({ code: '01234567' });
    expect(deleteAccountRequestSchema.safeParse({ code: '1234567' }).success).toBe(false);
  });
});

describe('checking an invitation', () => {
  it('takes the code as it was issued, without its surrounding spaces', () => {
    expect(checkInvitationRequestSchema.parse({ invitationCode: ' abc_DEF-123 ' })).toEqual({
      invitationCode: 'abc_DEF-123',
    });
  });

  it.each([
    {},
    { invitationCode: '' },
    { invitationCode: '   ' },
    { invitationCode: 'x'.repeat(201) },
  ])('refuses %j', (body) => {
    expect(checkInvitationRequestSchema.safeParse(body).success).toBe(false);
  });

  it('refuses a field the contract does not define', () => {
    expect(
      checkInvitationRequestSchema.safeParse({ invitationCode: 'abc', email: 'asha@example.com' })
        .success,
    ).toBe(false);
  });
});

describe('asking for a code', () => {
  it('needs only an email address to sign in', () => {
    expect(signInCodeRequestSchema.parse({ email: ' Asha@Example.com' })).toEqual({
      email: 'asha@example.com',
    });
  });

  it('carries the invitation and all three agreements to create an account', () => {
    expect(signInCodeRequestSchema.parse({ email: 'asha@example.com', signUp })).toEqual({
      email: 'asha@example.com',
      signUp,
    });
  });

  it.each(['age18OrOver', 'emailUse', 'terms'] as const)(
    'refuses a sign-up without the agreement %s',
    (missing) => {
      const { [missing]: _left, ...incomplete } = agreements;
      const result = signInCodeRequestSchema.safeParse({
        email: 'asha@example.com',
        signUp: { ...signUp, agreements: incomplete },
      });
      expect(result.success).toBe(false);
    },
  );

  it('refuses a sign-up without an invitation, or with agreements and nothing else', () => {
    expect(
      signInCodeRequestSchema.safeParse({ email: 'asha@example.com', signUp: { agreements } })
        .success,
    ).toBe(false);
    expect(
      signInCodeRequestSchema.safeParse({ email: 'asha@example.com', agreements }).success,
    ).toBe(false);
  });

  it('takes a version as text only: a ticked box is stated by sending its version', () => {
    for (const version of [true, '', 1, null]) {
      expect(acceptedAgreementsSchema.safeParse({ ...agreements, terms: version }).success).toBe(
        false,
      );
    }
  });

  it('asks for nothing else about the person', () => {
    for (const extra of [{ name: 'Asha' }, { phone: '5550100' }, { dateOfBirth: '1970-01-01' }]) {
      expect(
        signInCodeRequestSchema.safeParse({ email: 'asha@example.com', ...extra }).success,
      ).toBe(false);
    }
  });
});

describe('exchanging a code for a session', () => {
  it('takes the address and the code', () => {
    expect(
      verifySignInCodeRequestSchema.parse({ email: 'Asha@example.com ', code: '012345' }),
    ).toEqual({ email: 'asha@example.com', code: '012345' });
    expect(verifySignInCodeRequestSchema.safeParse({ email: 'asha@example.com' }).success).toBe(
      false,
    );
    expect(verifySignInCodeRequestSchema.safeParse({ code: '012345' }).success).toBe(false);
  });

  it('answers a browser with the account and no secret', () => {
    expect(sessionResponseSchema.parse({ account })).toEqual({ account });
  });

  it('answers an Android or iOS app with the session token as well', () => {
    const answer = { account, sessionToken: 'example-session-token' };
    expect(sessionResponseSchema.parse(answer)).toEqual(answer);
  });
});

describe('an account', () => {
  it('holds the email address, the date of joining and the three agreements', () => {
    expect(accountResponseSchema.parse(account)).toEqual(account);
    expect(agreementKinds).toEqual(['age18OrOver', 'emailUse', 'terms']);
    // The three given at sign-up, and the agreement to show a profile, which
    // is there only while the member has one (add-member-profiles).
    expect(Object.keys(accountResponseSchema.shape.agreements.shape).sort()).toEqual(
      [...agreementKinds, 'profileShownToMembers'].sort(),
    );
  });

  it('lists the agreement to show a profile while there is one, with both versions and when', () => {
    const agreed = {
      ...account,
      agreements: {
        ...account.agreements,
        profileShownToMembers: {
          terms: '2026-12-01',
          privacyNotice: '2026-12-02',
          acceptedAt: '2026-12-02T10:00:00.000Z',
        },
      },
    };
    expect(accountResponseSchema.parse(agreed)).toEqual(agreed);
    expect(
      accountResponseSchema.safeParse({
        ...account,
        agreements: { ...account.agreements, profileShownToMembers: { terms: '1' } },
      }).success,
    ).toBe(false);
  });

  it('is read leniently: what a newer server adds is dropped', () => {
    const fromNewerServer = {
      ...account,
      displayName: 'Asha',
      agreements: {
        ...account.agreements,
        communityRules: { version: '1', acceptedAt: '2027-01-01T00:00:00.000Z' },
      },
    };
    expect(accountResponseSchema.parse(fromNewerServer)).toEqual(account);
  });

  it('is deleted with the code sent to confirm it, and nothing else', () => {
    expect(deleteAccountRequestSchema.parse({ code: '654321' })).toEqual({ code: '654321' });
    expect(deleteAccountRequestSchema.safeParse({}).success).toBe(false);
    expect(deleteAccountRequestSchema.safeParse({ code: '654321', reason: 'x' }).success).toBe(
      false,
    );
  });

  it('leaves a closed-account record for 180 days', () => {
    expect(CLOSED_ACCOUNT_RETENTION_DAYS).toBe(180);
    // The email delivery service's own period, which the delete screen states.
    expect(EMAIL_SERVICE_RETENTION_DAYS).toBe(30);
    // And the country that service is in, which the sign-up screen states.
    expect(EMAIL_SERVICE_COUNTRY).toBe('US');
  });
});

describe('the documents in the configuration', () => {
  const config = { minimumVersions: { android: '1.0.0', ios: '1.0.0' }, featureFlags: {} };
  const documents = {
    terms: { version: '2026-12-01', url: 'https://www.example.com/terms' },
    privacyNotice: { version: '2026-12-01', url: 'https://www.example.com/privacy' },
    ageDeclaration: { version: '1' },
  };

  it('are optional, so a configuration without them still reads', () => {
    expect(configResponseSchema.parse(config)).toEqual(config);
  });

  it('give the current version of the terms, the privacy notice and the age declaration', () => {
    expect(configResponseSchema.parse({ ...config, documents })).toEqual({ ...config, documents });
  });

  it('are refused when one is incomplete, instead of offering sign-up without it', () => {
    const { privacyNotice: _left, ...incomplete } = documents;
    expect(configResponseSchema.safeParse({ ...config, documents: incomplete }).success).toBe(
      false,
    );
  });
});

describe('the code length in the configuration', () => {
  const config = { minimumVersions: { android: '1.0.0', ios: '1.0.0' }, featureFlags: {} };

  it('says how many digits a code has', () => {
    expect(configResponseSchema.parse({ ...config, signInCodeLength: 8 })).toEqual({
      ...config,
      signInCodeLength: 8,
    });
  });

  it('is optional to a client, which still reads an answer from a server built before it', () => {
    expect(configResponseSchema.parse(config)).toEqual(config);
  });

  it.each([0, 6.5, '8', 21])('refuses %j', (signInCodeLength) => {
    expect(configResponseSchema.safeParse({ ...config, signInCodeLength }).success).toBe(false);
  });
});

describe('the sign-in and account routes', () => {
  // The profile routes of add-member-profiles are held in test/profile.test.ts.
  const profileRoutes = new Set(['profile', 'saveProfile', 'deleteProfile', 'members', 'member']);
  const definitions: Record<string, RouteDefinition> = Object.fromEntries(
    Object.entries(routes).filter(([name]) => !profileRoutes.has(name)),
  );

  it('are the seven the design names, each at its method and path', () => {
    expect(
      Object.fromEntries(
        Object.entries(definitions)
          .filter(([name]) => !['health', 'readiness', 'config'].includes(name))
          .map(([name, route]) => [name, routeKey(route)]),
      ),
    ).toEqual({
      checkInvitation: 'POST /v1/invitations/check',
      requestSignInCode: 'POST /v1/sign-in/codes',
      verifySignInCode: 'POST /v1/sign-in/sessions',
      signOut: 'DELETE /v1/sign-in/sessions/current',
      account: 'GET /v1/account',
      requestAccountDeletionCode: 'POST /v1/account/deletion-codes',
      deleteAccount: 'DELETE /v1/account',
    });
  });

  it('need a session exactly where a member’s data is read or changed', () => {
    const needingSession = Object.entries(definitions)
      .filter(([, route]) => route.session === 'required')
      .map(([name]) => name)
      .sort();
    expect(needingSession).toEqual(
      ['account', 'deleteAccount', 'requestAccountDeletionCode', 'signOut'].sort(),
    );
    for (const [name, route] of Object.entries(definitions)) {
      expect(routeErrorCodes(route).includes('sign_in_required'), name).toBe(
        route.session === 'required',
      );
    }
  });

  it('always answer 202 with an empty body when a code is requested, whoever asks', () => {
    for (const route of [routes.requestSignInCode, routes.requestAccountDeletionCode]) {
      expect(route.success.status).toBe(202);
      expect(route.success.schema).toBe(emptyResponseSchema);
    }
  });

  it('never say an invitation is not valid when a code is requested', () => {
    expect(routeErrorCodes(routes.requestSignInCode)).not.toContain('invitation_not_valid');
    expect(routeErrorCodes(routes.checkInvitation)).toContain('invitation_not_valid');
    expect(routeErrorCodes(routes.verifySignInCode)).toContain('invitation_not_valid');
  });

  it('refuse a code with one answer where a code is checked', () => {
    expect(routeErrorCodes(routes.verifySignInCode)).toContain('code_not_accepted');
    expect(routeErrorCodes(routes.deleteAccount)).toContain('code_not_accepted');
  });

  it('can answer too_many_requests on the five routes that have a limit or a wait, and no other', () => {
    const limited = Object.entries(definitions)
      .filter(([, route]) => routeErrorCodes(route).includes('too_many_requests'))
      .map(([name]) => name)
      .sort();
    expect(limited).toEqual(
      [
        'checkInvitation',
        'deleteAccount',
        'requestAccountDeletionCode',
        'requestSignInCode',
        'verifySignInCode',
      ].sort(),
    );
  });

  it('never exempt a request that changes something from identifying the client', () => {
    for (const [name, route] of Object.entries(definitions)) {
      if (route.method === 'GET') continue;
      expect(route.clientIdentification, name).toBe('required');
      expect(route.minimumVersionEnforced, name).toBe(true);
    }
  });

  it('offer no way to create or list invitations', () => {
    const invitationRoutes = Object.values(definitions)
      .filter((route) => route.path.includes('invitation'))
      .map(routeKey);
    expect(invitationRoutes).toEqual(['POST /v1/invitations/check']);
  });
});
