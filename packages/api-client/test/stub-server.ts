import type { IncomingHttpHeaders, IncomingMessage, Server, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface ReceivedRequest {
  readonly method: string | undefined;
  readonly url: string | undefined;
  readonly headers: IncomingHttpHeaders;
  /** The request body as text. Empty when none was sent. */
  readonly body: string;
}

export type Handler = (request: IncomingMessage, response: ServerResponse) => void;

export interface StubServer {
  /** Origin to give the client, for example `http://127.0.0.1:54321`. */
  readonly baseUrl: string;
  /** Every request received so far, oldest first. */
  readonly requests: ReceivedRequest[];
  /** Sets how the server answers from now on. */
  respondWith(handler: Handler): void;
  close(): Promise<void>;
}

/** Answers with a JSON body. */
export function json(status: number, body: unknown): Handler {
  return (_request, response) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  };
}

/** Starts a real HTTP server on a free local port, standing in for the API. */
export async function startStubServer(): Promise<StubServer> {
  const requests: ReceivedRequest[] = [];
  let handler: Handler = json(500, {});

  const server: Server = createServer((request, response) => {
    // The whole request is read first, so a test can see the body that came with it.
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      requests.push({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      handler(request, response);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    respondWith(next) {
      handler = next;
    },
    close() {
      return new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        // Requests the test left hanging on purpose would otherwise keep it open.
        server.closeAllConnections();
      });
    },
  };
}
