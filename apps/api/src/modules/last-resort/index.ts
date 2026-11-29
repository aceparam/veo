import type { Logger } from '../logging/index.ts';

// What happens to a failure that nothing caught: an exception thrown outside
// any request, or a promise that was rejected with nobody waiting for it.
//
// Left to itself, Node prints the whole error: its message and every value
// attached to it. A failed database statement carries the statement's values
// there (`detail`, `parameters`), an email address included, and the line
// would sit in the server's log for as long as the log is kept. So such a
// failure is written down as its name and its code, and nothing else, and
// the process ends with status 1. Whatever runs the service starts it again.

/** A name or a code as the log takes it: letters, digits, "_" and ".", and not long. */
const PLAIN = /^[A-Za-z0-9_.]{1,60}$/;

/** The kind of thing that was thrown. Never its message. */
function nameOf(thrown: unknown): string {
  if (!(thrown instanceof Error)) return `thrown ${typeof thrown}`;
  // A name is a class's name, such as `TypeError`. One that is anything else
  // could have been put together from data, and is not repeated.
  return PLAIN.test(thrown.name) ? thrown.name : 'Error';
}

/** The error code of a failure or of its cause, such as `ECONNRESET` or a Postgres code. */
function codeOf(thrown: unknown): string | null {
  const cause = (thrown as { cause?: unknown } | null | undefined)?.cause;
  for (const candidate of [thrown, cause]) {
    const code = (candidate as { code?: unknown } | null | undefined)?.code;
    if (typeof code === 'string' && PLAIN.test(code)) return code;
  }
  return null;
}

export interface LastResortOptions {
  readonly logger: Logger;
  /** Ends the process. `process.exit` unless a test gives another. */
  readonly exit?: (status: number) => void;
  /** Where the two events are listened for. `process` unless a test gives another. */
  readonly on?: (
    event: 'uncaughtException' | 'unhandledRejection',
    handler: (thrown: unknown) => void,
  ) => void;
}

/**
 * Makes the two failures that nothing caught end the process with one log
 * line each: the event, the error's name and its code. Call it before
 * anything else that can fail.
 */
export function handleWhatNothingCaught({
  logger,
  exit = (status) => process.exit(status),
  on = (event, handler) => void process.on(event, handler),
}: LastResortOptions): void {
  const end = (event: string) => (thrown: unknown) => {
    try {
      logger.error(event, { errorName: nameOf(thrown), reason: codeOf(thrown) });
    } finally {
      exit(1);
    }
  };
  on('uncaughtException', end('uncaught_exception'));
  on('unhandledRejection', end('unhandled_rejection'));
}
