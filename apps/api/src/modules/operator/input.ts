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

/** Asks for one line. Resolves with it, or with `null` when no line came. */
export type Ask = (question: string) => Promise<string | null>;

/**
 * Reads one line from standard input, which is how a command is given an
 * email address or an invitation code. Neither is taken from the command
 * line: what is typed there stays in the shell's history and can be read in
 * the list of running programs.
 *
 * - When a person is at a terminal, they are shown the question and type
 *   the answer. Only the question is written here. What they type is shown
 *   to them by the terminal itself and passes through no stream of this
 *   program but standard input, so it cannot end up in a file that standard
 *   output or standard error is sent to.
 * - When standard input is a pipe or a file, the first line is taken and
 *   nothing is shown. Whatever follows is not read.
 *
 * Either way `null` means that standard input ended before a line came.
 *
 * Once the line is there, standard input is let go of for good. A command
 * asks once, and an input that stays open, as a wrapper script or a waiting
 * person leaves it, would otherwise keep the command from ending.
 */
export function createAsk(streams: LineStreams): Ask {
  return (question) =>
    new Promise((resolve) => {
      // Never as a terminal of readline's own: that would repeat every key on its output.
      const lines = createInterface({ input: streams.input, terminal: false });
      let answered = false;
      const answer = (line: string | null) => {
        if (answered) return;
        answered = true;
        resolve(line);
        lines.close();
        streams.input.destroy?.();
      };
      lines.once('close', () => answer(null));
      lines.once('line', answer);
      if (streams.input.isTTY === true) streams.prompt.write(question);
    });
}
