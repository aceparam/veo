import type { Clock } from '../clock/index.ts';
import type { Logger } from '../logging/index.ts';
import type { PurgeResult } from './purge.ts';

/** How long after the service has started the first purge runs. */
export const PURGE_FIRST_RUN_DELAY_MS = 5_000;

/** How long after one purge begins the next one begins, when it succeeds. */
export const PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** How long after a purge has failed it is tried again. */
export const PURGE_RETRY_DELAY_MS = 5 * 60 * 1000;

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
  /**
   * Begins: the first purge runs shortly afterwards, and then one every six
   * hours. One that fails is tried again every five minutes until one
   * succeeds.
   */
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
 * row. It is tried again five minutes later, and every five minutes after
 * that until one succeeds, the first run after start included. Otherwise a
 * database that was away for a moment would leave the retention periods
 * unenforced, and readiness without a time, for six hours. Once a purge
 * succeeds the next is six hours after it began, as always. A successful
 * purge is logged with how much it removed, which is eight numbers.
 *
 * Exactly one wait is outstanding at any time until the schedule is stopped,
 * and then none: a purge that fails while the service is stopping schedules
 * nothing.
 */
export function createPurgeSchedule(options: PurgeScheduleOptions): PurgeSchedule {
  const { clock, logger } = options;
  const timers = options.timers ?? systemTimers;
  let started = false;
  let stopped = false;
  let waiting: unknown;
  let running: Promise<void> | null = null;
  let lastSuccess: Date | null = null;

  /** Resolves to whether the purge succeeded. Never rejects. */
  async function purgeOnce(): Promise<boolean> {
    const now = clock();
    try {
      const removed = await options.purge(now);
      lastSuccess = now;
      logger.info('purge_finished', { ...removed });
      return true;
    } catch (error) {
      logger.error('purge_failed', {
        errorName: error instanceof Error ? error.name : `thrown ${typeof error}`,
        reason: codeOf(error),
      });
      return false;
    }
  }

  /** Replaces the outstanding wait, so that there is never more than one. */
  function wait(delayMs: number): void {
    timers.clear(waiting);
    waiting = timers.set(() => {
      if (stopped) return;
      // The next one first, so that it happens whatever becomes of this one.
      wait(PURGE_INTERVAL_MS);
      // Six hours is far longer than a purge takes. Should one still be
      // running, it is left to finish and this turn is passed over.
      if (running) return;
      running = purgeOnce().then((succeeded) => {
        running = null;
        // A failure brings the next turn forward, unless the service is
        // stopping: then nothing more is scheduled.
        if (!succeeded && !stopped) wait(PURGE_RETRY_DELAY_MS);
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
