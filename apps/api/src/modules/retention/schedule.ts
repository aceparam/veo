import type { Clock } from '../clock/index.ts';
import type { Logger } from '../logging/index.ts';
import type { PurgeResult } from './purge.ts';

/** How long after the service has started the first purge runs. */
export const PURGE_FIRST_RUN_DELAY_MS = 5_000;

/** How long after one purge begins the next one begins. */
export const PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Starting and cancelling a wait. The service uses the system's; a test uses its own. */
export interface Timers {
  /** Calls `run` once, after `delayMs`. Returns what `clear` needs to cancel it. */
  set(run: () => void, delayMs: number): unknown;
  clear(handle: unknown): void;
}

/**
 * The system's timers, each marked so that it never keeps the process
 * running: a service that has nothing left to do but wait for the next purge
 * may end.
 */
export const systemTimers: Timers = {
  set(run, delayMs) {
    const timer = setTimeout(run, delayMs);
    timer.unref();
    return timer;
  },
  clear(handle) {
    clearTimeout(handle as NodeJS.Timeout);
  },
};

export interface PurgeScheduleOptions {
  /** Deletes everything that is past its time, as of `now`. */
  readonly purge: (now: Date) => Promise<PurgeResult>;
  readonly clock: Clock;
  readonly logger: Logger;
  /** Replaces the system's timers. For tests. */
  readonly timers?: Timers;
}

export interface PurgeSchedule {
  /** Begins: the first purge runs shortly afterwards, and then one every six hours. */
  start(): void;
  /**
   * Ends: no purge begins from now on. Resolves when a purge that was already
   * running has finished, so that the database may be closed after it.
   */
  stop(): Promise<void>;
  /** When a scheduled purge last succeeded, as the time it worked from. `null` until one has. */
  readonly lastSuccessAt: () => Date | null;
}

function codeOf(error: unknown): string | null {
  for (const candidate of [error, (error as { cause?: unknown } | null)?.cause]) {
    const code = (candidate as { code?: unknown } | null | undefined)?.code;
    if (typeof code === 'string' && code !== '') return code;
  }
  return null;
}

/**
 * Runs the purge inside the service: shortly after it starts and every six
 * hours from then on, for as long as the process runs, whether or not anyone
 * signs in. Nothing outside the process is needed, and nothing needs to be
 * set: there is no setting for the interval.
 *
 * A purge that fails is logged, with the name and code of the error and
 * nothing else, since a database error's message can hold a value from a
 * row. The next purge is not affected: it was already scheduled when the
 * failed one began. A successful purge is logged with how much it removed,
 * which is six numbers.
 */
export function createPurgeSchedule(options: PurgeScheduleOptions): PurgeSchedule {
  const { clock, logger } = options;
  const timers = options.timers ?? systemTimers;
  let started = false;
  let stopped = false;
  let waiting: unknown;
  let running: Promise<void> | null = null;
  let lastSuccess: Date | null = null;

  async function purgeOnce(): Promise<void> {
    const now = clock();
    try {
      const removed = await options.purge(now);
      lastSuccess = now;
      logger.info('purge_finished', { ...removed });
    } catch (error) {
      logger.error('purge_failed', {
        errorName: error instanceof Error ? error.name : `thrown ${typeof error}`,
        reason: codeOf(error),
      });
    }
  }

  function wait(delayMs: number): void {
    waiting = timers.set(() => {
      if (stopped) return;
      // The next one first, so that it happens whatever becomes of this one.
      wait(PURGE_INTERVAL_MS);
      // Six hours is far longer than a purge takes. Should one still be
      // running, it is left to finish and this turn is passed over.
      if (running) return;
      running = purgeOnce().finally(() => {
        running = null;
      });
    }, delayMs);
  }

  return {
    start() {
      if (started || stopped) return;
      started = true;
      wait(PURGE_FIRST_RUN_DELAY_MS);
    },
    async stop() {
      stopped = true;
      timers.clear(waiting);
      await running;
    },
    lastSuccessAt: () => lastSuccess,
  };
}
