import type { Logger } from '../logging/index.ts';

export interface ShutdownSteps {
  readonly logger: Logger;
  /** Stops accepting requests and resolves when those in progress have been answered. */
  readonly stopListening: () => Promise<void>;
  /** The work started after responses, which must be allowed to finish. */
  readonly background: { drain(): Promise<void> };
  readonly closeDatabase: () => Promise<void>;
}

/**
 * Stops the service in an order that loses nothing: first no new requests,
 * then the work that was started after a response is allowed to finish (an
 * email being sent, whose code is otherwise stored but never arrives), and
 * only then is the database closed, because that work uses it.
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
      await attempt('stop_listening', steps.stopListening);
      await attempt('drain_background', () => steps.background.drain());
      await attempt('close_database', steps.closeDatabase);
    })();
    return stopping;
  };
}
