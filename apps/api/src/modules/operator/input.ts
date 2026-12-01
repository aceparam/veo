import { createInterface } from 'node:readline';

/** Where a line is read from, and where a person at a terminal is asked for it. */
export interface LineStreams {
  /** Standard input. `isTTY` says whether a person is typing into it. */
  readonly input: NodeJS.ReadableStream & {
    readonly isTTY?: boolean;
    destroy?: () => unknown;
  };
  /** Where the question is written when a person is asked. Not where answers go. */
  readonly prompt: NodeJS.WritableStream;
}

/**
 * Asks for one line. Resolves with it, or with `null` when no line came.
 * A command may ask more than once: each answer is the next line.
 */
export type Ask = (question: string) => Promise<string | null>;

/** An `Ask` that holds standard input until it is let go of. */
export interface HeldAsk extends Ask {
  /** Lets go of standard input for good. Call once the command has finished. */
  readonly release: () => void;
}

/**
 * Reads lines from standard input, which is how a command is given an
 * email address, an invitation code, or another line it asks for. None is
 * taken from the command line: what is typed there stays in the shell's
 * history and can be read in the list of running programs.
 *
 * - When a person is at a terminal, they are shown each question and type
 *   the answer. Only the question is written here. What they type is shown
 *   to them by the terminal itself and passes through no stream of this
 *   program but standard input, so it cannot end up in a file that standard
 *   output or standard error is sent to.
 * - When standard input is a pipe or a file, each question takes the next
 *   line and nothing is shown.
 *
 * Either way `null` means that standard input ended before a line came.
 *
 * Standard input is let go of for good when `release` is called, which
 * whoever runs a command does once it has finished (`src/operator.ts`). An
 * input that stays open, as a wrapper script or a waiting person leaves it,
 * would otherwise keep the command from ending.
 */
export function createAsk(streams: LineStreams): HeldAsk {
  let lines: ReturnType<typeof createInterface> | undefined;
  const waiting: ((line: string | null) => void)[] = [];
  const unread: string[] = [];
  let ended = false;
  let released = false;

  const release = () => {
    if (released) return;
    released = true;
    lines?.close();
    streams.input.destroy?.();
    for (const answer of waiting.splice(0)) answer(null);
  };

  const ask = (question: string) =>
    new Promise<string | null>((resolve) => {
      if (released || ended) {
        resolve(unread.shift() ?? null);
        return;
      }
      if (lines === undefined) {
        // Never as a terminal of readline's own: that would repeat every key on its output.
        lines = createInterface({ input: streams.input, terminal: false });
        lines.on('line', (line) => {
          const answer = waiting.shift();
          if (answer) answer(line);
          else unread.push(line);
        });
        lines.once('close', () => {
          ended = true;
          for (const answer of waiting.splice(0)) answer(null);
        });
      }
      const ready = unread.shift();
      if (ready !== undefined) {
        resolve(ready);
        return;
      }
      waiting.push(resolve);
      if (streams.input.isTTY === true) streams.prompt.write(question);
    });

  return Object.assign(ask, { release });
}
