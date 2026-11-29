import type { Logger } from '../logging/index.ts';

/** Work that is done after a request has been answered. */
export interface BackgroundTask {
  /** A fixed name for the log, such as `send_sign_in_code`. Never anything from a request. */
  readonly name: string;
  /** The identifier of the request the work belongs to, for the log. */
  readonly requestId: string;
  readonly work: () => Promise<void>;
}

export interface BackgroundTasks {
  /**
   * Starts a task after the caller has returned, and returns at once. The
   * task cannot fail the caller: whatever it throws is caught and logged.
   */
  run(task: BackgroundTask): void;
  /**
   * Resolves when every task that was started has finished, including tasks
   * started while waiting. Shutdown waits on this; so do the tests.
   */
  drain(): Promise<void>;
}

export interface BackgroundOptions {
  readonly logger: Logger;
  /**
   * Decides when a task that was handed over begins. The service lets the
   * current turn of the event loop finish first, so the response is on its
   * way before the work starts. A test can hold tasks back to look at what
   * exists before any has run.
   */
  readonly defer?: (start: () => void) => void;
}

function nameOf(error: unknown): string {
  return error instanceof Error ? error.name : `thrown ${typeof error}`;
}

function codeOf(error: unknown): string | null {
  for (const candidate of [error, (error as { cause?: unknown } | null)?.cause]) {
    const code = (candidate as { code?: unknown } | null | undefined)?.code;
    if (typeof code === 'string' && code !== '') return code;
  }
  return null;
}

/**
 * Runs work after the response, in this process. There is no queue: a task
 * that is lost with the process is not retried. That suits what it is used
 * for, sending a code that lives ten minutes, where "send again" is the
 * retry.
 *
 * A failure is logged with the task's name, the request identifier and the
 * name and code of the error, and with nothing else. The error's message is
 * left out on purpose: an email service or the database may have put the
 * address in it.
 */
export function createBackgroundTasks(options: BackgroundOptions): BackgroundTasks {
  const { logger } = options;
  const defer = options.defer ?? ((start: () => void) => void setImmediate(start));
  const running = new Set<Promise<void>>();

  return {
    run(task) {
      const finished = new Promise<void>((resolve) => {
        defer(() => {
          // `work` is called inside the chain, so a task that throws before
          // its first `await` is caught like any other failure.
          void Promise.resolve()
            .then(() => task.work())
            .catch((error: unknown) => {
              logger.error('background_task_failed', {
                task: task.name,
                requestId: task.requestId,
                errorName: nameOf(error),
                reason: codeOf(error),
              });
            })
            .finally(resolve);
        });
      });
      running.add(finished);
      void finished.finally(() => running.delete(finished));
    },
    async drain() {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
