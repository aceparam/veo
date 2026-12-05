import { randomBytes } from 'node:crypto';

import type { AccountResponse, RouteName } from '@app/contract';
import { fillPath, routes } from '@app/contract';

import { createInvitations } from '../../src/modules/invitations/index.ts';
import type { EmailMessage } from '../../src/modules/sign-in/index.ts';
import type { TestApp } from './app.ts';
import { codeInText } from './codes.ts';
import {
  CURRENT_AGREEMENTS,
  identifiedAs,
  MEMBER_ORIGIN,
  TEST_NETWORK_ORIGIN_HEADER,
  webClient,
} from './app.ts';

// The steps a person goes through, as requests to the API, so a test can say
// "a signed-in member" in one line. Every step uses the real routes; only an
// invitation is made the way the operator's command makes one.

/** The member web app in a browser: identified as web, calling from its own origin. */
export const browser: Readonly<Record<string, string>> = { ...webClient, Origin: MEMBER_ORIGIN };

/** A current Android app: no `Origin`, as an app that is not a page sends none. */
export const androidApp: Readonly<Record<string, string>> = identifiedAs('android', '2.0.0');

/** A current iOS app. */
export const iosApp: Readonly<Record<string, string>> = identifiedAs('ios', '2.0.0');

/** The name of the cookie a browser carries its session in. */
export const SESSION_COOKIE_NAME = '__Host-session';

/** An address nobody has used in this test file. All test addresses are under example.com. */
export function newEmail(): string {
  return `person-${randomBytes(6).toString('hex')}@example.com`;
}

export interface CallOptions {
  readonly body?: unknown;
  /** Who is calling: `browser`, `androidApp`, or a person's `client`. Default: `browser`. */
  readonly client?: Readonly<Record<string, string>>;
  /** More headers, which win over the client's. */
  readonly headers?: Readonly<Record<string, string>>;
  /**
   * The network address the request is reported to come from. By default
   * every call comes from an address of its own, so the per-origin limits of
   * one test never reach another. `null` leaves it unknown.
   */
  readonly network?: string | null;
  /** The values of the path's parameters, such as `{ profileId }`. */
  readonly params?: Readonly<Record<string, string>>;
}

/** Calls one route of the contract by name. */
export async function call(
  testApp: TestApp,
  name: RouteName,
  options: CallOptions = {},
): Promise<Response> {
  const route = routes[name];
  const network =
    options.network === undefined ? `test-${randomBytes(6).toString('hex')}` : options.network;
  return testApp.app.request(fillPath(route.path, options.params), {
    method: route.method,
    headers: {
      ...(options.client ?? browser),
      ...(network === null ? {} : { [TEST_NETWORK_ORIGIN_HEADER]: network }),
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
}

/** Creates one invitation, as the operator's command does, and returns its code. */
export async function invite(testApp: TestApp, label?: string): Promise<string> {
  const [code] = await createInvitations(testApp.db, {
    count: 1,
    now: testApp.clock.now(),
    ...(label === undefined ? {} : { label }),
  });
  if (!code) throw new Error('no invitation was created');
  return code;
}

/** The code in an email: its one number of `SIGN_IN_CODE_LENGTH` digits. Throws if there is none. */
export function codeIn(message: EmailMessage | undefined): string {
  if (!message) throw new Error('there is no email');
  return codeInText(message.text);
}

/** The emails sent to an address so far, oldest first. */
export function emailsTo(testApp: TestApp, email: string): EmailMessage[] {
  return testApp.emails.sent.filter((message) => message.to === email);
}

/** The code in the latest email to an address. Fails when none was sent. */
export function latestCode(testApp: TestApp, email: string): string {
  const messages = emailsTo(testApp, email);
  if (messages.length === 0) throw new Error(`no email was sent to ${email}`);
  return codeIn(messages.at(-1));
}

/** Asks for a code and waits until the API has done everything that follows from it. */
export async function requestCode(
  testApp: TestApp,
  body: unknown,
  options: Omit<CallOptions, 'body'> = {},
): Promise<Response> {
  const response = await call(testApp, 'requestSignInCode', { ...options, body });
  await testApp.settle();
  return response;
}

/** The body that asks for a code to create an account with an invitation. */
export function signUpRequest(email: string, invitationCode: string) {
  return { email, signUp: { invitationCode, agreements: { ...CURRENT_AGREEMENTS } } };
}

/** A signed-in person, and how to call the API as them. */
export interface Person {
  readonly email: string;
  /** The session secret, as the client holds it. */
  readonly secret: string;
  /** The headers of a request made by this person's client, with the session. */
  readonly client: Readonly<Record<string, string>>;
  /** The account as the API returned it when the person signed in. */
  readonly account: AccountResponse;
  /** The answer to the request that signed them in. */
  readonly response: Response;
}

/** The session secret in a `Set-Cookie` header, or `null`. */
export function sessionCookieOf(response: Response): string | null {
  for (const cookie of response.headers.getSetCookie()) {
    const match = /^__Host-session=([^;]*)/.exec(cookie);
    if (match) return match[1] || null;
  }
  return null;
}

/** Exchanges an address and a code for a session. Fails the test unless it works. */
export async function verify(
  testApp: TestApp,
  email: string,
  code: string,
  client: Readonly<Record<string, string>> = browser,
): Promise<Person> {
  const response = await call(testApp, 'verifySignInCode', { client, body: { email, code } });
  if (response.status !== 200) {
    throw new Error(`signing in was answered ${response.status}: ${await response.clone().text()}`);
  }
  const body = (await response.clone().json()) as {
    account: AccountResponse;
    sessionToken?: string;
  };
  const fromBrowser = 'Origin' in client;
  const secret = fromBrowser ? sessionCookieOf(response) : body.sessionToken;
  if (!secret) throw new Error('signing in gave no session');
  return {
    email,
    secret,
    client: fromBrowser
      ? { ...client, Cookie: `${SESSION_COOKIE_NAME}=${secret}` }
      : { ...client, Authorization: `Bearer ${secret}` },
    account: body.account,
    response,
  };
}

export interface SignUpOptions {
  readonly email?: string;
  /** `browser` (the default), `androidApp` or `iosApp`. */
  readonly client?: Readonly<Record<string, string>>;
}

/** Creates an account through an invitation and signs in: a member with a session. */
export async function signUp(testApp: TestApp, options: SignUpOptions = {}): Promise<Person> {
  const email = options.email ?? newEmail();
  const client = options.client ?? browser;
  const invitationCode = await invite(testApp);
  const response = await requestCode(testApp, signUpRequest(email, invitationCode), { client });
  if (response.status !== 202) throw new Error(`asking for a code was answered ${response.status}`);
  return verify(testApp, email, latestCode(testApp, email), client);
}

/** Signs a member in again, with a new session. */
export async function signIn(
  testApp: TestApp,
  email: string,
  client: Readonly<Record<string, string>> = browser,
): Promise<Person> {
  const response = await requestCode(testApp, { email }, { client });
  if (response.status !== 202) throw new Error(`asking for a code was answered ${response.status}`);
  return verify(testApp, email, latestCode(testApp, email), client);
}

/** Asks for a code to delete the account and returns it once it has been sent. */
export async function deletionCode(testApp: TestApp, person: Person): Promise<string> {
  const before = emailsTo(testApp, person.email).length;
  const response = await call(testApp, 'requestAccountDeletionCode', { client: person.client });
  if (response.status !== 202) {
    throw new Error(`asking for a deletion code was answered ${response.status}`);
  }
  await testApp.settle();
  if (emailsTo(testApp, person.email).length === before) {
    throw new Error('no deletion code was sent');
  }
  return latestCode(testApp, person.email);
}
