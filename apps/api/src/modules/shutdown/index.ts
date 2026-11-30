import type { Server } from 'node:http';
import type { Socket } from 'node:net';

import type { Logger } from '../logging/index.ts';

/**
 * Makes an HTTP server able to stop without waiting on its clients. Returns
 * the function that stops it: no new connection is taken, every request in
 * progress is answered in full, and each connection is closed as soon as it
 * has no request in progress. The promise resolves when the last one is
 * closed.
 *
 * `server.close()` alone does not do this. It waits for every open
 * connection to end, and the client decides when that is. A browser keeps
 * spare connections open on which it has sent nothing yet, and Node counts
 * such a connection as busy until its header timeout, a minute or more
 * later. The service would go on running after SIGTERM all that time, with
 * the steps that follow not started, until the host gave up and killed it.
 * So this keeps count of the requests in progress on each connection and
 * closes the connections itself.
 *
 * Call it when the server is created, before a connection can arrive.
 */
export function stoppable(server: Server): () => Promise<void> {
  /** Every open connection, with the number of requests in progress on it. */
  const inProgress = new Map<Socket, number>();
  let stopping = false;

  server.on('connection', (socket: Socket) => {
    inProgress.set(socket, 0);
    socket.once('close', () => inProgress.delete(socket));
  });
  server.on('request', (request, response) => {
    const { socket } = request;
    inProgress.set(socket, (inProgress.get(socket) ?? 0) + 1);
    // Emitted once the answer has been handed over in full, or the
    // connection has gone.
    response.once('close', () => {
      const count = inProgress.get(socket);
      if (count === undefined) return;
      inProgress.set(socket, count - 1);
      // The answer is written out before the connection is closed.
      if (stopping && count === 1) socket.destroySoon();
    });
  });

  let stopped: Promise<void> | undefined;
  return () => {
    stopped ??= new Promise<void>((resolve) => {
      stopping = true;
      server.close(() => resolve());
      for (const [socket, count] of inProgress) {
        if (count === 0) socket.destroy();
      }
    });
    return stopped;
  };
}

export interface ShutdownSteps {
  readonly logger: Logger;
  /**
   * Ends work that runs on a schedule (the purge): nothing scheduled begins
   * from now on, and it resolves when a run already under way has finished.
   */
  readonly stopSchedule: () => Promise<void>;
  /** Stops accepting requests and resolves when those in progress have been answered. */
  readonly stopListening: () => Promise<void>;
  /** The work started after responses, which must be allowed to finish. */
  readonly background: { drain(): Promise<void> };
  readonly closeDatabase: () => Promise<void>;
}

/**
 * Stops the service in an order that loses nothing: first the schedule, so
 * that no purge begins while the service is stopping; then no new requests;
 * then the work that was started after a response is allowed to finish (an
 * email being sent, whose code is otherwise stored but never arrives); and
 * only then is the database closed, because all of that work uses it.
 *
 * Calling it again while it runs returns the same promise. A step that fails
 * is logged by name and does not stop the steps after it.
 */
export function createShutdown(steps: ShutdownSteps): (signal: string) => Promise<void> {
  let stopping: Promise<void> | undefined;

  async function attempt(step: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      steps.logger.error('shutdown_step_failed', {
        step,
        errorName: error instanceof Error ? error.name : `thrown ${typeof error}`,
      });
    }
  }

  return (signal) => {
    stopping ??= (async () => {
      steps.logger.info('stopping', { signal });
      await attempt('stop_schedule', steps.stopSchedule);
      await attempt('stop_listening', steps.stopListening);
      await attempt('drain_background', () => steps.background.drain());
      await attempt('close_database', steps.closeDatabase);
    })();
    return stopping;
  };
}
