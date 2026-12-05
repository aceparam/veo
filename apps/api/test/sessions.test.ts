import type { RouteName } from '@app/contract';
import { errorResponseSchema, routes, sessionResponseSchema } from '@app/contract';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { findMemberByEmail, setMemberStatus } from '../src/modules/accounts/index.ts';
import { hashSecret } from '../src/modules/secrets/index.ts';
import type { TestApp } from './support/app.ts';
import {
  createTestApp,
  identifiedAs,
  MEMBER_ORIGIN,
  SITE_ORIGIN,
  webClient,
} from './support/app.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';
import type { Person } from './support/flows.ts';
import {
  androidApp,
  browser,
  call,
  deletionCode,
  iosApp,
  latestCode,
  requestCode,
  SESSION_COOKIE_NAME,
  sessionCookieOf,
  signIn,
  signUp,
} from './support/flows.ts';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, closed_account, member cascade`,
  ),
);

interface StoredSession {
  id: string;
  secret_hash: string;
  channel: string;
  client_platform: string;
  created_at: string;
  last_used_at: string;
  expires_at: string;
  absolute_expires_at: string;
  ended_at: string | null;
}

async function storedSessions(): Promise<StoredSession[]> {
  const result = await db.execute(sql`select * from session order by created_at, id`);
  return result.rows as unknown as StoredSession[];
}

/** The stored record of the session a secret belongs to. */
async function sessionOf(secret: string | null | undefined): Promise<StoredSession | undefined> {
  const hash = hashSecret(secret ?? '');
  return (await storedSessions()).find((stored) => stored.secret_hash === hash);
}

const account = (testApp: TestApp, client: Readonly<Record<string, string>>) =>
  call(testApp, 'account', { client });

/** An error answer without the identifier that differs between any two requests. */
async function refusal(response: Response) {
  const { requestId: _requestId, ...rest } = errorResponseSchema.parse(await response.json());
  return { status: response.status, ...rest };
}

const SIGN_IN_REQUIRED = {
  status: 401,
  code: 'sign_in_required',
  message: 'Sign in to use this route.',
};

/** Signs a member in from the given client and returns the raw answer and its text. */
async function signInAnswer(testApp: TestApp, client: Readonly<Record<string, string>>) {
  const member = await signUp(testApp);
  await requestCode(testApp, { email: member.email });
  const response = await call(testApp, 'verifySignInCode', {
    client,
    body: { email: member.email, code: latestCode(testApp, member.email) },
  });
  const text = await response.clone().text();
  return { member, response, text };
}

describe('signing in from a browser', () => {
  it('gives the session as a cookie that scripts cannot read, belongs to this host alone and lasts 180 days', async () => {
    const testApp = createTestApp();
    const { response } = await signInAnswer(testApp, browser);

    expect(response.status).toBe(200);
    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(1);
    const [nameAndValue, ...attributes] = (cookies[0] ?? '').split('; ');
    expect(nameAndValue).toMatch(/^__Host-session=[A-Za-z0-9_-]{43}$/);
    expect(attributes.sort()).toEqual([
      'HttpOnly',
      `Max-Age=${180 * 24 * 60 * 60}`,
      'Path=/',
      'SameSite=Strict',
      'Secure',
    ]);
    // The prefix is honoured by browsers only without a Domain.
    expect(cookies[0]?.toLowerCase()).not.toContain('domain');
  });

  it('never puts the session secret in the body', async () => {
    const testApp = createTestApp();
    const { response, text } = await signInAnswer(testApp, browser);
    const secret = sessionCookieOf(response) ?? 'no cookie';

    const body = sessionResponseSchema.parse(JSON.parse(text));
    expect(body.sessionToken).toBeUndefined();
    expect(Object.keys(body)).toEqual(['account']);
    expect(text).not.toContain(secret);
  });

  it.each([
    ['Android', androidApp],
    ['iOS', iosApp],
  ])(
    'never puts the secret in the body when the page claims to be the %s app',
    async (_name, mobile) => {
      for (const origin of [
        MEMBER_ORIGIN,
        SITE_ORIGIN,
        'https://elsewhere.example.test',
        'null',
        '',
      ]) {
        const testApp = createTestApp();
        const { response, text } = await signInAnswer(testApp, { ...mobile, Origin: origin });

        expect(response.status).toBe(200);
        const secret = sessionCookieOf(response);
        // It has an Origin header, so it is a browser: a cookie, and no token.
        expect(secret, origin).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(text).not.toContain(secret ?? 'no cookie');
        expect(JSON.parse(text)).not.toHaveProperty('sessionToken');
        // And the session is a browser's: it is refused as a bearer token.
        expect(
          (await account(testApp, { ...mobile, Authorization: `Bearer ${secret ?? ''}` })).status,
        ).toBe(401);
        expect(await sessionOf(secret)).toMatchObject({ channel: 'cookie' });
      }
    },
  );

  it('keeps the person signed in: the cookie is accepted from the member web app', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp, { client: browser });
    const response = await account(testApp, member.client);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ email: member.email });
  });
});

describe('signing in from the Android or iOS app', () => {
  it.each([
    ['android', androidApp],
    ['ios', iosApp],
  ])(
    'gives the %s app the session secret once, in the body, and sets no cookie',
    async (platform, client) => {
      const testApp = createTestApp();
      const { response, text } = await signInAnswer(testApp, client);

      expect(response.status).toBe(200);
      expect(response.headers.getSetCookie()).toEqual([]);
      const body = sessionResponseSchema.parse(JSON.parse(text));
      expect(body.sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

      const signedIn = { ...client, Authorization: `Bearer ${body.sessionToken ?? ''}` };
      expect((await account(testApp, signedIn)).status).toBe(200);
      expect(await sessionOf(body.sessionToken)).toMatchObject({
        channel: 'bearer',
        client_platform: platform,
      });
    },
  );
});

describe('what is stored about a session', () => {
  it('is the hash of the secret, when it started and was last used, and which kind of client it is', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp, { client: browser });
    const [stored] = await storedSessions();

    expect(Object.keys(stored ?? {}).sort()).toEqual([
      'absolute_expires_at',
      'channel',
      'client_platform',
      'created_at',
      'ended_at',
      'expires_at',
      'id',
      'last_used_at',
      'member_id',
      'secret_hash',
    ]);
    expect(stored).toMatchObject({
      secret_hash: hashSecret(member.secret),
      channel: 'cookie',
      client_platform: 'web',
      ended_at: null,
    });
    const started = testApp.clock.now().getTime();
    expect(new Date(stored?.created_at ?? '').getTime()).toBe(started);
    expect(new Date(stored?.last_used_at ?? '').getTime()).toBe(started);
    expect(new Date(stored?.expires_at ?? '').getTime()).toBe(started + 90 * DAY);
    expect(new Date(stored?.absolute_expires_at ?? '').getTime()).toBe(started + 180 * DAY);
  });

  it('never includes the secret itself, anywhere in the database', async () => {
    const testApp = createTestApp();
    const viaCookie = await signUp(testApp, { client: browser });
    const viaToken = await signUp(testApp, { client: androidApp });

    const everything = await db.execute<{ row: string }>(sql`
      select session::text as row from session
      union all select member::text from member
      union all select account_event::text from account_event
      union all select sign_in_code::text from sign_in_code
      union all select rate_limit::text from rate_limit`);
    const text = JSON.stringify(everything.rows);
    expect(text).not.toContain(viaCookie.secret);
    expect(text).not.toContain(viaToken.secret);
    expect(text).toContain(hashSecret(viaCookie.secret));
  });

  it('holds no network address and no device identifier, whatever the request carried', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await requestCode(testApp, { email: member.email });
    await call(testApp, 'verifySignInCode', {
      client: androidApp,
      network: '203.0.113.7',
      headers: { 'User-Agent': 'TestPhone/1.0 (Pixel 9)', 'X-Device-Id': 'device-1234' },
      body: { email: member.email, code: latestCode(testApp, member.email) },
    });

    const text = JSON.stringify(await storedSessions());
    expect(text).not.toContain('203.0.113.7');
    expect(text).not.toContain('TestPhone');
    expect(text).not.toContain('device-1234');
  });
});

describe('a route that needs a session', () => {
  const memberRoutes = (Object.keys(routes) as RouteName[]).filter(
    (name) => routes[name].session === 'required',
  );

  it('is each of sign-out, the account, the deletion code, deleting the account and the five profile routes', () => {
    expect(memberRoutes.sort()).toEqual([
      'account',
      'deleteAccount',
      'deleteProfile',
      'member',
      'members',
      'profile',
      'requestAccountDeletionCode',
      'saveProfile',
      'signOut',
    ]);
  });

  it.each(memberRoutes)(
    '%s answers 401 sign_in_required without one, whether profiles are on or off',
    async (name) => {
      for (const profilesOn of [false, true]) {
        const testApp = createTestApp({ profilesOn });
        for (const client of [browser, androidApp]) {
          const response = await call(testApp, name, {
            client,
            ...('request' in routes[name] ? { body: { code: '123456' } } : {}),
            ...(name === 'member'
              ? { params: { profileId: '00000000-0000-4000-8000-000000000000' } }
              : {}),
          });
          expect(response.headers.get('Cache-Control')).toBe('no-store');
          expect(await refusal(response)).toEqual(SIGN_IN_REQUIRED);
        }
      }
    },
  );

  it('answers the same 401 for a session that is missing, unknown, malformed, ended, expired or carried the wrong way', async () => {
    const testApp = createTestApp();
    const viaCookie = await signUp(testApp, { client: browser });
    const viaToken = await signUp(testApp, { client: androidApp });
    const cookie = (secret: string) => ({ ...browser, Cookie: `${SESSION_COOKIE_NAME}=${secret}` });
    const bearer = (value: string) => ({ ...androidApp, Authorization: value });

    const ended = await signIn(testApp, viaToken.email, androidApp);
    expect((await call(testApp, 'signOut', { client: ended.client })).status).toBe(200);

    const refused: Record<string, Readonly<Record<string, string>>> = {
      'no session, from a browser': browser,
      'no session, from an app': androidApp,
      'a cookie with a secret nobody was given': cookie('A'.repeat(43)),
      'a token nobody was given': bearer(`Bearer ${'A'.repeat(43)}`),
      'a cookie with nothing in it': cookie(''),
      'a cookie that is far too long': cookie('A'.repeat(5000)),
      'a token with characters a secret never has': bearer('Bearer abc.def/ghi+jkl=='),
      'an Authorization header that is not a bearer token': bearer(`Basic ${viaToken.secret}`),
      'a bearer token in lower case': bearer(`bearer ${viaToken.secret}`),
      'a bearer token with nothing after it': bearer('Bearer '),
      'a bearer token followed by something else': bearer(`Bearer ${viaToken.secret} extra`),
      'the secret alone as Authorization': bearer(viaToken.secret),
      'a session that was signed out': ended.client,
      // Each secret is real and alive, and is presented the other way.
      'a cookie session sent as a bearer token': bearer(`Bearer ${viaCookie.secret}`),
      'a bearer session sent as a cookie': cookie(viaToken.secret),
      'the hash of a secret in place of the secret': bearer(
        `Bearer ${hashSecret(viaToken.secret)}`,
      ),
    };
    for (const [why, client] of Object.entries(refused)) {
      expect(await refusal(await account(testApp, client)), why).toEqual(SIGN_IN_REQUIRED);
    }

    // The two sessions were alive all along.
    expect((await account(testApp, viaCookie.client)).status).toBe(200);
    expect((await account(testApp, viaToken.client)).status).toBe(200);
  });

  it('refuses the session of a member who has been suspended, even if the session itself was left running', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const record = await findMemberByEmail(db, member.email);
    await setMemberStatus(db, record?.id ?? '', 'suspended');

    expect((await storedSessions())[0]?.ended_at).toBeNull();
    expect(await refusal(await account(testApp, member.client))).toEqual(SIGN_IN_REQUIRED);
  });
});

describe('how long a session lasts', () => {
  it('keeps a person signed in when they come back the next day', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    testApp.clock.advance(DAY);
    expect((await account(testApp, member.client)).status).toBe(200);
  });

  it('ends after 90 days without use, and not a moment before', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp, { client: androidApp });

    testApp.clock.advance(90 * DAY - 1);
    // Looked at without using it, so the 90 days still run from the start.
    expect((await storedSessions())[0]?.ended_at).toBeNull();
    testApp.clock.advance(1);
    expect(await refusal(await account(testApp, member.client))).toEqual(SIGN_IN_REQUIRED);
  });

  it('is still good on day 89, and the 90 days then start again', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);

    testApp.clock.advance(89 * DAY);
    expect((await account(testApp, member.client)).status).toBe(200);
    testApp.clock.advance(89 * DAY);
    expect((await account(testApp, member.client)).status).toBe(200);
  });

  it('ends 180 days after it began, however recently it was used', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);

    // Used every 30 days, so it is never idle for long.
    for (let month = 1; month <= 5; month += 1) {
      testApp.clock.advance(30 * DAY);
      expect((await account(testApp, member.client)).status, `day ${month * 30}`).toBe(200);
    }
    testApp.clock.advance(30 * DAY - 1);
    expect((await account(testApp, member.client)).status).toBe(200);
    testApp.clock.advance(1);
    expect(await refusal(await account(testApp, member.client))).toEqual(SIGN_IN_REQUIRED);
  });

  it('records the time of last use at most once an hour', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const started = testApp.clock.now().getTime();
    const lastUsed = async () =>
      new Date((await storedSessions())[0]?.last_used_at ?? '').getTime();
    const expires = async () => new Date((await storedSessions())[0]?.expires_at ?? '').getTime();

    testApp.clock.advance(HOUR - 1);
    for (let uses = 0; uses < 3; uses += 1) await account(testApp, member.client);
    expect(await lastUsed()).toBe(started);
    expect(await expires()).toBe(started + 90 * DAY);

    testApp.clock.advance(1);
    await account(testApp, member.client);
    expect(await lastUsed()).toBe(started + HOUR);
    expect(await expires()).toBe(started + HOUR + 90 * DAY);

    testApp.clock.advance(30 * MINUTE);
    await account(testApp, member.client);
    expect(await lastUsed()).toBe(started + HOUR);
    // The 180 days never move.
    expect(new Date((await storedSessions())[0]?.absolute_expires_at ?? '').getTime()).toBe(
      started + 180 * DAY,
    );
  });

  it('does not write on every request: a request within the hour only reads', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const before = await db.execute<{ xmin: string }>(sql`select xmin::text as xmin from session`);
    testApp.clock.advance(10 * MINUTE);
    await account(testApp, member.client);
    const after = await db.execute<{ xmin: string }>(sql`select xmin::text as xmin from session`);
    expect(after.rows).toEqual(before.rows);
  });
});

describe('a signed-in request from a browser', () => {
  const withCookie = (member: Person, origin: string | null) => {
    const { Origin: _origin, ...rest } = member.client;
    return origin === null ? rest : { ...rest, Origin: origin };
  };

  it('is accepted from the member web app, which is told it may read the answer with credentials', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const response = await account(testApp, withCookie(member, MEMBER_ORIGIN));

    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(MEMBER_ORIGIN);
    expect(response.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it.each([
    ['the public site', SITE_ORIGIN],
    ['an unknown site', 'https://elsewhere.example.test'],
    ['a subdomain of the member web app', 'https://evil.member.example.test'],
    ['the member web app over plain HTTP', 'http://member.example.test'],
    ['the member web app on another port', 'https://member.example.test:8443'],
    ['a page with no origin of its own', 'null'],
    ['an empty origin', ''],
  ])('is refused from %s although the browser sent the cookie', async (_name, origin) => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const client = withCookie(member, origin);

    const response = await account(testApp, client);
    expect(response.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    const text = await response.clone().text();
    expect(await refusal(response)).toEqual(SIGN_IN_REQUIRED);
    expect(text).not.toContain(member.email);

    // Nothing that changes something gets through either.
    const code = await deletionCode(testApp, member);
    const sentBefore = testApp.emails.sent.length;
    expect((await call(testApp, 'requestAccountDeletionCode', { client })).status).toBe(401);
    expect((await call(testApp, 'deleteAccount', { client, body: { code } })).status).toBe(401);
    expect((await call(testApp, 'signOut', { client })).status).toBe(401);
    await testApp.settle();
    expect(testApp.emails.sent).toHaveLength(sentBefore);

    // The member is still there and still signed in.
    expect((await account(testApp, member.client)).status).toBe(200);
  });

  it('is refused from the origin that used to be the member web app once another is configured', async () => {
    const first = createTestApp();
    const member = await signUp(first);
    const moved = createTestApp({
      configuration: { memberAppOrigin: SITE_ORIGIN },
    });

    expect((await account(moved, withCookie(member, MEMBER_ORIGIN))).status).toBe(401);
    expect((await account(moved, withCookie(member, SITE_ORIGIN))).status).toBe(200);
  });

  it('with no Origin header may read, as a page served from the same host as the API does, and may change nothing', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const sameOrigin = withCookie(member, null);

    // Browsers leave Origin out of a same-origin GET...
    expect((await account(testApp, sameOrigin)).status).toBe(200);
    // ...and put it in every request that changes something, so one without it is not from a page.
    const code = await deletionCode(testApp, member);
    expect((await call(testApp, 'requestAccountDeletionCode', { client: sameOrigin })).status).toBe(
      401,
    );
    expect(
      (await call(testApp, 'deleteAccount', { client: sameOrigin, body: { code } })).status,
    ).toBe(401);
    expect((await call(testApp, 'signOut', { client: sameOrigin })).status).toBe(401);
    expect((await account(testApp, member.client)).status).toBe(200);
  });

  it('with no Origin header may read with HEAD as well as GET', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const sameOrigin = withCookie(member, null);

    const response = await testApp.app.request(routes.account.path, {
      method: 'HEAD',
      headers: sameOrigin,
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
    // Without the cookie the same request is not signed in.
    const { Cookie: _cookie, ...signedOut } = sameOrigin;
    expect(
      (await testApp.app.request(routes.account.path, { method: 'HEAD', headers: signedOut }))
        .status,
    ).toBe(401);
  });

  describe('with no Origin header, when the browser says where the request started', () => {
    const from = (member: Person, site: string) => ({
      ...withCookie(member, null),
      'Sec-Fetch-Site': site,
    });

    it('is accepted when it started on the page’s own origin', async () => {
      const testApp = createTestApp();
      const member = await signUp(testApp);
      const response = await account(testApp, from(member, 'same-origin'));
      expect(response.status).toBe(200);
      expect(
        (
          await testApp.app.request(routes.account.path, {
            method: 'HEAD',
            headers: from(member, 'same-origin'),
          })
        ).status,
      ).toBe(200);
    });

    it.each([
      ['a sibling subdomain or another port of the same site', 'same-site'],
      ['another site', 'cross-site'],
      ['the address bar or a bookmark, not a page', 'none'],
      ['a value no browser sends', 'same-origin, cross-site'],
      ['an empty value', ''],
      ['the right words in capitals', 'Same-Origin'],
    ])('is refused as sign_in_required when it started from %s', async (_name, site) => {
      const testApp = createTestApp();
      const member = await signUp(testApp);

      for (const method of ['GET', 'HEAD']) {
        const response = await testApp.app.request(routes.account.path, {
          method,
          headers: from(member, site),
        });
        expect(response.status, method).toBe(401);
        if (method === 'GET') {
          const text = await response.clone().text();
          expect(await refusal(response)).toEqual(SIGN_IN_REQUIRED);
          expect(text).not.toContain(member.email);
        }
      }
      // The session itself is untouched: the member web app still uses it.
      expect((await account(testApp, member.client)).status).toBe(200);
    });

    it('still changes nothing, even when it says same-origin: a change needs an Origin', async () => {
      const testApp = createTestApp();
      const member = await signUp(testApp);
      const client = from(member, 'same-origin');
      const code = await deletionCode(testApp, member);

      expect((await call(testApp, 'requestAccountDeletionCode', { client })).status).toBe(401);
      expect((await call(testApp, 'deleteAccount', { client, body: { code } })).status).toBe(401);
      expect((await call(testApp, 'signOut', { client })).status).toBe(401);
      expect((await account(testApp, member.client)).status).toBe(200);
    });
  });

  it('is judged by its Origin when it has one, whatever Sec-Fetch-Site says: the member web app may be on a sibling host', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);

    for (const site of ['same-site', 'same-origin', 'cross-site']) {
      // From the member web app: accepted. That is what a browser sends when
      // the app and the API are two subdomains, or two ports in development.
      expect(
        (await account(testApp, { ...member.client, 'Sec-Fetch-Site': site })).status,
        site,
      ).toBe(200);
      // From anywhere else: refused, as before.
      expect(
        (
          await account(testApp, {
            ...withCookie(member, SITE_ORIGIN),
            'Sec-Fetch-Site': site,
          })
        ).status,
        site,
      ).toBe(401);
    }
  });

  it('does not ask an app for Sec-Fetch-Site: a bearer token is accepted with or without it', async () => {
    const testApp = createTestApp();
    const viaToken = await signUp(testApp, { client: androidApp });
    expect((await account(testApp, viaToken.client)).status).toBe(200);
    expect(
      (await account(testApp, { ...viaToken.client, 'Sec-Fetch-Site': 'cross-site' })).status,
    ).toBe(200);
  });

  it('cannot use a bearer token: a page is given its session as a cookie and no other way', async () => {
    const testApp = createTestApp();
    const viaToken = await signUp(testApp, { client: androidApp });

    for (const origin of [MEMBER_ORIGIN, SITE_ORIGIN, 'https://elsewhere.example.test']) {
      const response = await account(testApp, { ...viaToken.client, Origin: origin });
      expect(await refusal(response), origin).toEqual(SIGN_IN_REQUIRED);
    }
    expect((await account(testApp, viaToken.client)).status).toBe(200);
  });

  it('is not made signed-in by an Authorization header when the cookie is from the wrong origin', async () => {
    const testApp = createTestApp();
    const viaCookie = await signUp(testApp);
    const viaToken = await signUp(testApp, { client: androidApp });
    const response = await account(testApp, {
      ...webClient,
      Origin: SITE_ORIGIN,
      Cookie: `${SESSION_COOKIE_NAME}=${viaCookie.secret}`,
      Authorization: `Bearer ${viaToken.secret}`,
    });
    expect(response.status).toBe(401);
  });
});

describe('a request that changes something', () => {
  const changing = (Object.keys(routes) as RouteName[]).filter(
    (name) => routes[name].method !== 'GET',
  );

  it('is each of the eight routes that are not a GET', () => {
    expect(changing.sort()).toEqual([
      'checkInvitation',
      'deleteAccount',
      'deleteProfile',
      'requestAccountDeletionCode',
      'requestSignInCode',
      'saveProfile',
      'signOut',
      'verifySignInCode',
    ]);
    for (const name of changing) expect(routes[name].clientIdentification).toBe('required');
  });

  it.each(changing)(
    '%s is refused without client identification, even with a valid session and a valid body, and changes nothing',
    async (name) => {
      const testApp = createTestApp();
      const member = await signUp(testApp);
      const code = await deletionCode(testApp, member);
      const bodies: Partial<Record<RouteName, unknown>> = {
        checkInvitation: { invitationCode: 'anything' },
        requestSignInCode: { email: member.email },
        verifySignInCode: { email: member.email, code },
        deleteAccount: { code },
      };
      const sentBefore = testApp.emails.sent.length;
      const limitsBefore = await db.execute(sql`select key, count from rate_limit order by key`);

      const identifications: Array<Record<string, string>> = [
        {},
        { 'X-Client-Platform': 'web' },
        { 'X-Client-Version': '1.0.0' },
        { 'X-Client-Platform': 'windows', 'X-Client-Version': '1.0.0' },
        { 'X-Client-Platform': 'web', 'X-Client-Version': 'latest' },
      ];
      for (const identification of identifications) {
        const response = await call(testApp, name, {
          client: {
            ...identification,
            Origin: MEMBER_ORIGIN,
            Cookie: `${SESSION_COOKIE_NAME}=${member.secret}`,
          },
          ...(name in bodies ? { body: bodies[name] } : {}),
        });
        expect(response.status).toBe(400);
        expect(errorResponseSchema.parse(await response.json()).code).toBe(
          'client_identification_required',
        );
      }
      await testApp.settle();

      // Not signed out, not deleted, nothing sent, nothing counted.
      expect((await account(testApp, member.client)).status).toBe(200);
      expect(testApp.emails.sent).toHaveLength(sentBefore);
      expect((await db.execute(sql`select key, count from rate_limit order by key`)).rows).toEqual(
        limitsBefore.rows,
      );
    },
  );

  it.each(['POST', 'DELETE', 'PUT', 'PATCH'])(
    'is refused without client identification on any path at all: %s',
    async (method) => {
      const testApp = createTestApp();
      for (const path of ['/v1/health', '/v1/config', '/v1/account', '/v1/anything/else']) {
        const response = await testApp.app.request(path, {
          method,
          headers: { Origin: MEMBER_ORIGIN },
        });
        expect(response.status, `${method} ${path}`).toBe(400);
      }
    },
  );
});

describe('signing out', () => {
  it('ends the session on the server at once: the same cookie is refused from then on', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp, { client: browser });
    testApp.clock.advance(5 * MINUTE);

    const response = await call(testApp, 'signOut', { client: member.client });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
    expect(response.headers.get('Cache-Control')).toBe('no-store');

    expect(await refusal(await account(testApp, member.client))).toEqual(SIGN_IN_REQUIRED);
    const [stored] = await storedSessions();
    expect(new Date(stored?.ended_at ?? '')).toEqual(testApp.clock.now());
    // Later too.
    testApp.clock.advance(DAY);
    expect((await account(testApp, member.client)).status).toBe(401);
  });

  it('tells the browser to forget the cookie, with the attributes it was set with', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp, { client: browser });
    const response = await call(testApp, 'signOut', { client: member.client });

    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(1);
    const [nameAndValue, ...attributes] = (cookies[0] ?? '').split('; ');
    expect(nameAndValue).toBe('__Host-session=');
    expect(attributes.sort()).toEqual([
      'HttpOnly',
      'Max-Age=0',
      'Path=/',
      'SameSite=Strict',
      'Secure',
    ]);
  });

  it('ends a session of the Android app: the token is refused from then on', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp, { client: androidApp });

    const response = await call(testApp, 'signOut', { client: member.client });
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await refusal(await account(testApp, member.client))).toEqual(SIGN_IN_REQUIRED);
  });

  it('ends that session and no other: the same person stays signed in elsewhere', async () => {
    const testApp = createTestApp();
    const onLaptop = await signUp(testApp, { client: browser });
    const onPhone = await signIn(testApp, onLaptop.email, androidApp);
    const someoneElse = await signUp(testApp);

    await call(testApp, 'signOut', { client: onLaptop.client });

    expect((await account(testApp, onLaptop.client)).status).toBe(401);
    expect((await account(testApp, onPhone.client)).status).toBe(200);
    expect((await account(testApp, someoneElse.client)).status).toBe(200);
  });

  it('cannot be done twice, or without a session', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    expect((await call(testApp, 'signOut', { client: member.client })).status).toBe(200);
    expect(await refusal(await call(testApp, 'signOut', { client: member.client }))).toEqual(
      SIGN_IN_REQUIRED,
    );
    expect(await refusal(await call(testApp, 'signOut'))).toEqual(SIGN_IN_REQUIRED);
  });

  it('lets the person sign in again afterwards', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await call(testApp, 'signOut', { client: member.client });

    const again = await signIn(testApp, member.email);
    expect(again.secret).not.toBe(member.secret);
    expect((await account(testApp, again.client)).status).toBe(200);
  });

  it('is not recorded as an account event: only what the specification lists is', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    await db.execute(sql`truncate table account_event`);
    await call(testApp, 'signOut', { client: member.client });
    expect((await db.execute(sql`select * from account_event`)).rows).toEqual([]);
  });
});

describe('answers about sign-in and the account', () => {
  it('are all marked as not to be stored, the refusals as well', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    expect(member.response.headers.get('Cache-Control')).toBe('no-store');

    const responses = [
      await account(testApp, member.client),
      await account(testApp, browser),
      await call(testApp, 'requestSignInCode', { body: { email: member.email } }),
      await call(testApp, 'requestSignInCode', { body: {} }),
      await call(testApp, 'verifySignInCode', { body: { email: member.email, code: '000000' } }),
      await call(testApp, 'requestAccountDeletionCode', { client: member.client }),
      await call(testApp, 'deleteAccount', { client: member.client, body: { code: '000000' } }),
      await call(testApp, 'signOut', { client: member.client }),
      // Refused before it reaches the route.
      await testApp.app.request(routes.account.path, { headers: { Origin: MEMBER_ORIGIN } }),
      await testApp.app.request(routes.account.path, { headers: identifiedAs('android', '0.0.1') }),
    ];
    await testApp.settle();
    for (const response of responses) {
      expect(response.headers.get('Cache-Control'), String(response.status)).toBe('no-store');
    }
  });
});
