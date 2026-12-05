import type { RouteName } from '@app/contract';
import { errorResponseSchema, routes } from '@app/contract';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { parseInput, readJsonBody } from '../src/modules/errors/index.ts';
import type { TestApp } from './support/app.ts';
import {
  createTestApp,
  TEST_DOCUMENTS,
  TEST_NETWORK_ORIGIN_HEADER,
  webClient,
} from './support/app.ts';
import { fileTestDatabase, migrateTestSchema } from './support/database.ts';
import {
  androidApp,
  browser,
  call,
  deletionCode,
  invite,
  latestCode,
  newEmail,
  requestCode,
  signUp,
  signUpRequest,
} from './support/flows.ts';

// A request must say its body is JSON before the body is read. A page on
// another site can make a browser post a form or plain text anywhere without
// asking first; `application/json` it can only send after the browser has
// asked the API, which answers the origins it was told about and no other.

const { db } = fileTestDatabase();

beforeAll(() => migrateTestSchema());
beforeEach(() =>
  db.execute(
    sql`truncate table sign_in_code, rate_limit, code_failure, session, agreement, invitation, account_event, closed_account, member cascade`,
  ),
);

async function count(table: string): Promise<number> {
  const result = await db.execute<{ count: string }>(
    sql`select count(*) as count from ${sql.identifier(table)}`,
  );
  return Number(result.rows[0]?.count);
}

async function refusal(response: Response) {
  const body = errorResponseSchema.parse(await response.json());
  return { status: response.status, code: body.code, fields: body.fields };
}

const NOT_JSON = {
  status: 400,
  code: 'invalid_request',
  fields: [{ field: '(request)', message: 'Send the body with Content-Type: application/json.' }],
};

/** Content types a browser sends without asking the API first, and others that are not JSON. */
const refusedTypes: ReadonlyArray<readonly [string, string | null]> = [
  ['plain text', 'text/plain'],
  ['plain text with a character set, as a script gets by default', 'text/plain;charset=UTF-8'],
  ['a form', 'application/x-www-form-urlencoded'],
  ['a form with files', 'multipart/form-data; boundary=x'],
  ['no content type at all', null],
  ['an empty content type', ''],
  ['text/json', 'text/json'],
  ['a type that only ends in json', 'application/ld+json'],
  ['a type that only starts with application/json', 'application/jsonp'],
  ['two types', 'text/plain, application/json'],
  ['JSON named only in a parameter', 'text/plain; type=application/json'],
];

const acceptedTypes = [
  'application/json',
  'application/json; charset=utf-8',
  'application/json;charset=UTF-8',
  'Application/JSON',
  'application/json ; charset=utf-8',
];

describe('reading the body of a request', () => {
  const inputSchema = z.strictObject({ word: z.string() });

  function withBodyRoute(): TestApp {
    return createTestApp({
      extraRoutes: (app) =>
        app.post('/v1/test/body', async (c) =>
          c.json(parseInput(inputSchema, await readJsonBody(c))),
        ),
    });
  }

  it.each(acceptedTypes)('reads JSON sent as %j', async (contentType) => {
    const response = await withBodyRoute().app.request('/v1/test/body', {
      method: 'POST',
      headers: { ...webClient, 'Content-Type': contentType },
      body: JSON.stringify({ word: 'hello' }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ word: 'hello' });
  });

  it.each(refusedTypes)(
    'refuses %s as invalid_request without reading the body, although the body is good JSON',
    async (_name, contentType) => {
      let pulled = 0;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += 1;
          controller.enqueue(new TextEncoder().encode(JSON.stringify({ word: 'hello' })));
          controller.close();
        },
      });
      const response = await withBodyRoute().app.request('/v1/test/body', {
        method: 'POST',
        headers: { ...webClient, ...(contentType === null ? {} : { 'Content-Type': contentType }) },
        body,
        duplex: 'half',
      } as RequestInit);

      expect(await refusal(response)).toEqual(NOT_JSON);
      // The stream fills its own small buffer when it is created; nothing was taken from it.
      expect(pulled).toBeLessThanOrEqual(1);
    },
  );
});

describe('a request for a code sent as plain text, with the client headers', () => {
  it('is refused as invalid_request: nothing is counted, stored or sent', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const limitsBefore = await count('rate_limit');
    const sentBefore = testApp.emails.sent.length;

    for (const client of [browser, androidApp]) {
      const response = await testApp.app.request(routes.requestSignInCode.path, {
        method: 'POST',
        headers: {
          ...client,
          [TEST_NETWORK_ORIGIN_HEADER]: 'plain-text-caller',
          'Content-Type': 'text/plain',
        },
        body: JSON.stringify({ email: member.email }),
      });
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      const text = await response.clone().text();
      expect(await refusal(response)).toEqual(NOT_JSON);
      expect(text).not.toContain(member.email);
    }
    await testApp.settle();

    expect(await count('rate_limit')).toBe(limitsBefore);
    expect(await count('sign_in_code')).toBe(0);
    expect(testApp.emails.sent).toHaveLength(sentBefore);
    expect(testApp.logLines.join('\n')).not.toContain(member.email);

    // The same body, said to be JSON, is served.
    expect((await requestCode(testApp, { email: member.email })).status).toBe(202);
    expect(testApp.emails.sent).toHaveLength(sentBefore + 1);
  });
});

describe('every route that takes a body', () => {
  const withBody = (Object.keys(routes) as RouteName[]).filter((name) => 'request' in routes[name]);

  it('is each of the five the contract gives a request body', () => {
    expect(withBody.sort()).toEqual([
      'checkInvitation',
      'deleteAccount',
      'requestSignInCode',
      'saveProfile',
      'verifySignInCode',
    ]);
  });

  it.each(refusedTypes)(
    'refuses a good body sent as %s, and does nothing',
    async (_name, contentType) => {
      // Profiles on, so that saving one gets as far as reading its body.
      const testApp = createTestApp({ profilesOn: true });
      const invitationCode = await invite(testApp);
      const joining = newEmail();
      await requestCode(testApp, signUpRequest(joining, invitationCode));
      const member = await signUp(testApp);
      const forDeletion = await deletionCode(testApp, member);
      const bodies: Partial<Record<RouteName, unknown>> = {
        checkInvitation: { invitationCode },
        requestSignInCode: { email: member.email },
        verifySignInCode: { email: joining, code: latestCode(testApp, joining) },
        deleteAccount: { code: forDeletion },
        saveProfile: {
          displayName: 'Asha Rao',
          agreement: {
            terms: TEST_DOCUMENTS.terms.version,
            privacyNotice: TEST_DOCUMENTS.privacyNotice.version,
          },
        },
      };
      const before = {
        members: await count('member'),
        sessions: await count('session'),
        codes: await db.execute(sql`select id, attempts from sign_in_code order by id`),
        limits: await count('rate_limit'),
        sent: testApp.emails.sent.length,
      };

      for (const name of withBody) {
        const route = routes[name];
        const response = await testApp.app.request(route.path, {
          method: route.method,
          headers: {
            ...(name === 'deleteAccount' || name === 'saveProfile' ? member.client : browser),
            [TEST_NETWORK_ORIGIN_HEADER]: 'not-json-caller',
            ...(contentType === null ? {} : { 'Content-Type': contentType }),
          },
          body: JSON.stringify(bodies[name]),
        });
        expect(await refusal(response), name).toEqual(NOT_JSON);
      }
      await testApp.settle();

      // No account was created or deleted, no code was tried, nothing was counted or sent.
      expect(await count('member')).toBe(before.members);
      expect(await count('session')).toBe(before.sessions);
      expect(
        (await db.execute(sql`select id, attempts from sign_in_code order by id`)).rows,
      ).toEqual(before.codes.rows);
      // One count was started: saving a profile is counted against the
      // member's allowance before its body is read (the order of checks of
      // add-member-profiles, decision 3). Nothing else was counted.
      expect(await count('rate_limit')).toBe(before.limits + 1);
      expect(await count('profile')).toBe(0);
      expect(testApp.emails.sent).toHaveLength(before.sent);
      expect((await call(testApp, 'account', { client: member.client })).status).toBe(200);
    },
  );

  it.each(acceptedTypes)('serves a good body sent as %j', async (contentType) => {
    const testApp = createTestApp();
    const invitationCode = await invite(testApp);
    const email = newEmail();
    const send = (name: RouteName, body: unknown, client = browser) =>
      testApp.app.request(routes[name].path, {
        method: routes[name].method,
        headers: { ...client, 'Content-Type': contentType },
        body: JSON.stringify(body),
      });

    expect((await send('checkInvitation', { invitationCode })).status).toBe(200);
    expect((await send('requestSignInCode', signUpRequest(email, invitationCode))).status).toBe(
      202,
    );
    await testApp.settle();
    const signedUp = await send('verifySignInCode', { email, code: latestCode(testApp, email) });
    expect(signedUp.status).toBe(200);
    const cookie = signedUp.headers.getSetCookie()[0]?.split(';')[0] ?? '';
    const signedIn = { ...browser, Cookie: cookie };
    expect((await call(testApp, 'requestAccountDeletionCode', { client: signedIn })).status).toBe(
      202,
    );
    await testApp.settle();
    const code = latestCode(testApp, email);
    expect((await send('deleteAccount', { code }, signedIn)).status).toBe(200);
    expect(await count('member')).toBe(0);
  });
});

describe('a route that takes no body', () => {
  it('needs no content type: signing out and asking for a deletion code work without one', async () => {
    const testApp = createTestApp();
    for (const client of [browser, androidApp]) {
      const member = await signUp(testApp, { client });
      expect('Content-Type' in member.client).toBe(false);

      const asked = await call(testApp, 'requestAccountDeletionCode', { client: member.client });
      expect(asked.status).toBe(202);
      await testApp.settle();

      const signedOut = await testApp.app.request(routes.signOut.path, {
        method: 'DELETE',
        headers: member.client,
      });
      expect(signedOut.status).toBe(200);
      expect(await signedOut.json()).toEqual({});
      expect((await call(testApp, 'account', { client: member.client })).status).toBe(401);
    }
  });

  it('is not refused for a content type it has no use for', async () => {
    const testApp = createTestApp();
    const member = await signUp(testApp);
    const headers = { ...member.client, 'Content-Type': 'text/plain' };

    expect((await testApp.app.request(routes.account.path, { headers })).status).toBe(200);
    expect(
      (await testApp.app.request(routes.signOut.path, { method: 'DELETE', headers })).status,
    ).toBe(200);
  });
});
