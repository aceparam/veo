import type { IncomingHttpHeaders, Server } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';

import { RESEND_SEND_URL } from '../../src/modules/sign-in/index.ts';
import { codeInText } from './codes.ts';

// Stands in for the email delivery service: a real HTTP server on this
// machine that keeps every request it is sent and answers as a test tells
// it to. The sender under test is the real one; only the last step, which
// machine the request reaches, is the test's.

/** A credential for the tests. It was never issued by anyone and opens nothing. */
export const TEST_SENDING_CREDENTIAL = 'test-only-sending-credential-opens-nothing';

/** The address the tests send from. */
export const TEST_FROM_ADDRESS = 'signin@example.com';

/**
 * The name the tests send under: the one they build the sender with
 * themselves, and the one they give a running service as `PRODUCT_NAME`, as
 * a deployment does. It is made up. With a real sender the service refuses
 * to start without one, and with the message catalogue's own.
 */
export const TEST_FROM_NAME = 'Example Name';

/** Text the stub puts in its refusals. Finding it anywhere else is a leak of the vendor's answer. */
export const VENDOR_ANSWER_MARKER = 'vendor-answer-marker';

export interface StubRequest {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  /** The body as it was sent. */
  readonly text: string;
  /** The body, read as JSON. */
  readonly json: unknown;
}

export type StubAnswer =
  /** Accepts the email, as the delivery service does: 200 and an identifier. */
  | { readonly kind: 'accept' }
  /** Answers with a status and a body that repeats what it was sent, recipient included. */
  | { readonly kind: 'refuse'; readonly status: number; readonly name: string }
  /** Sends the request elsewhere. */
  | { readonly kind: 'redirect'; readonly location: string }
  /** Takes the request and never answers. */
  | { readonly kind: 'hang' };

export interface ResendStub {
  /** Where the stub listens, such as `http://127.0.0.1:41234`. */
  readonly url: string;
  /** Every request received so far, oldest first. */
  readonly requests: StubRequest[];
  /** How many requests were given up by the caller before an answer. */
  readonly abandoned: () => number;
  /** From now on every request is answered this way. Default: accepted. */
  answer(answer: StubAnswer): void;
  /**
   * Makes a request the way `fetch` does, except that a request for the
   * delivery service's address goes to the stub instead. A request for any
   * other address fails the test.
   */
  readonly transport: typeof fetch;
  close(): Promise<void>;
}

export async function startResendStub(): Promise<ResendStub> {
  const requests: StubRequest[] = [];
  const sockets = new Set<Socket>();
  let abandoned = 0;
  let current: StubAnswer = { kind: 'accept' };

  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
      requests.push({
        method: request.method ?? '',
        path: request.url ?? '',
        headers: request.headers,
        text,
        json,
      });

      const answer = current;
      if (answer.kind === 'hang') {
        response.on('close', () => {
          if (!response.writableEnded) abandoned += 1;
        });
        return;
      }
      if (answer.kind === 'redirect') {
        response.writeHead(307, { Location: answer.location }).end();
        return;
      }
      if (answer.kind === 'accept') {
        response
          .writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ id: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794' }));
        return;
      }
      // A refusal that repeats everything it was told, as a careless service might.
      response.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          statusCode: answer.status,
          name: answer.name,
          message: `${VENDOR_ANSWER_MARKER}: could not send to ${text} with ${request.headers.authorization ?? ''}`,
        }),
      );
    });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url,
    requests,
    abandoned: () => abandoned,
    answer(answer) {
      current = answer;
    },
    transport: (input, init) => {
      if (input !== RESEND_SEND_URL) {
        throw new Error('The sender asked for an address other than the delivery service.');
      }
      return fetch(`${url}/emails`, init);
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** The code in the latest email the stub was handed for an address. */
export function codeHandedOver(stub: ResendStub, email: string): string {
  const bodies = stub.requests
    .map((request) => request.json as { to?: string[]; text?: string } | undefined)
    .filter((body) => body?.to?.[0] === email);
  const last = bodies.at(-1);
  if (!last) throw new Error('the stub was handed no email for that address');
  return codeInText(last.text);
}
