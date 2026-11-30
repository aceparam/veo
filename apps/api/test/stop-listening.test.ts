import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { connect } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { stoppable } from '../src/modules/shutdown/index.ts';
import { testDatabaseUrl } from './support/database.ts';
import { serviceEnvironment } from './support/environment.ts';
import { startService } from './support/process.ts';

// Stopping must not wait on the service's clients. A browser keeps
// connections open that it is not using, and a server that waits for them
// goes on running after SIGTERM until its host kills it. Found by the
// member app's integration test, where a real browser was still open when
// the service was stopped.

/** Longer than stopping may take, and far shorter than Node's own timeouts for a silent connection. */
const PROMPT_MS = 2000;

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

const opened: { server: Server; sockets: Socket[] }[] = [];

async function listen(handler: Handler) {
  const server = createServer(handler);
  const stop = stoppable(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const entry = { server, sockets: [] as Socket[] };
  opened.push(entry);

  /** A client's connection, open and with nothing sent on it yet. */
  const open = () =>
    new Promise<Socket>((resolve) => {
      const socket = connect(port, '127.0.0.1', () => resolve(socket));
      // A connection the server closes is expected here, and not an error.
      socket.on('error', () => undefined);
      entry.sockets.push(socket);
    });
  return { port, stop, open };
}

afterEach(async () => {
  for (const { server, sockets } of opened.splice(0)) {
    for (const socket of sockets) socket.destroy();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

/** Whether a promise settles within the time stopping may take. */
function isPrompt(promise: Promise<unknown>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), PROMPT_MS);
  });
  return Promise.race([promise.then(() => true), late]).finally(() => clearTimeout(timer));
}

const closedByServer = (socket: Socket) =>
  new Promise<void>((resolve) => socket.once('close', () => resolve()));

/** Everything the server sends on a connection until it closes it. */
function received(socket: Socket): Promise<string> {
  let text = '';
  socket.on('data', (chunk: Buffer) => (text += chunk.toString()));
  return closedByServer(socket).then(() => text);
}

const get = (path: string) => `GET ${path} HTTP/1.1\r\nHost: localhost\r\n\r\n`;

describe('stopping a server that has clients', () => {
  it('does not wait for a connection on which nothing was ever sent', async () => {
    const { stop, open } = await listen((_request, response) => response.end('ok'));
    const unused = await open();
    const closed = closedByServer(unused);

    expect(await isPrompt(stop())).toBe(true);
    expect(await isPrompt(closed)).toBe(true);
  });

  it('does not wait for a connection that is idle after an answered request', async () => {
    const { stop, open } = await listen((_request, response) => response.end('ok'));
    const kept = await open();
    const answered = new Promise<void>((resolve) => kept.once('data', () => resolve()));
    kept.write(get('/'));
    await answered;

    expect(await isPrompt(stop())).toBe(true);
  });

  it('answers a request in progress in full before it closes the connection', async () => {
    let finish = () => undefined as void;
    let taken = () => undefined as void;
    const requestTaken = new Promise<void>((resolve) => (taken = resolve));
    const { stop, open } = await listen((_request, response) => {
      response.write('first half, ');
      finish = () => void response.end('second half');
      taken();
    });
    const socket = await open();
    const everything = received(socket);
    socket.write(get('/slow'));
    await requestTaken;

    let stopped = false;
    const stopping = stop().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 100));
    // Still waiting: the request has not been answered yet.
    expect(stopped).toBe(false);

    finish();
    expect(await isPrompt(stopping)).toBe(true);
    const text = await everything;
    expect(text).toContain('first half, ');
    expect(text).toContain('second half');
  });

  it('takes no new connection once it has been asked to stop', async () => {
    const { port, stop } = await listen((_request, response) => response.end('ok'));
    await stop();

    const refused = await new Promise<boolean>((resolve) => {
      const socket = connect(port, '127.0.0.1', () => {
        socket.destroy();
        resolve(false);
      });
      socket.on('error', () => resolve(true));
    });
    expect(refused).toBe(true);
  });

  it('gives the same answer when asked to stop twice', async () => {
    const { stop } = await listen((_request, response) => response.end('ok'));
    expect(stop()).toBe(stop());
    await stop();
  });
});

describe('the running service, stopped while a client holds a connection', () => {
  it('ends on SIGTERM although the client never used the connection and never closes it', async () => {
    const service = await startService({ ...serviceEnvironment, DATABASE_URL: testDatabaseUrl() });
    const { port } = new URL(service.baseUrl);
    const held = await new Promise<Socket>((resolve) => {
      const socket = connect(Number(port), '127.0.0.1', () => resolve(socket));
      socket.on('error', () => undefined);
    });

    try {
      const stopping = service.stop();
      expect(await isPrompt(stopping)).toBe(true);
      const finished = await stopping;
      expect(finished.exitCode).toBe(0);
      expect(finished.stderr).toBe('');
    } finally {
      // If the service is still waiting, this lets it go.
      held.destroy();
    }
  });
});
