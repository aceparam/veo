import { SIGN_IN_CODE_LENGTH } from '@app/contract';

/**
 * Finds the code in the text of an email: the one number of exactly
 * `SIGN_IN_CODE_LENGTH` digits in it. Throws when there is none, or more
 * than one, so that a test that reads codes from emails cannot quietly stop
 * finding them if the length changes. `test/no-leaks.test.ts` depends on
 * this: a code it cannot find is a code it does not look for in the logs.
 */
export function codeInText(text: string | undefined): string {
  const numbers = (text ?? '').match(codeNumbers()) ?? [];
  if (numbers.length !== 1) {
    throw new Error(
      `expected one ${SIGN_IN_CODE_LENGTH}-digit code in the email, found ${numbers.length}`,
    );
  }
  return numbers[0];
}

/** Every run of exactly `SIGN_IN_CODE_LENGTH` digits, not part of a longer number. */
export function codeNumbers(): RegExp {
  return new RegExp(`(?<![0-9])[0-9]{${SIGN_IN_CODE_LENGTH}}(?![0-9])`, 'g');
}

/** A code of the right length that is certainly not the given one. */
export function codeOtherThan(code: string): string {
  if (code.length !== SIGN_IN_CODE_LENGTH) {
    throw new Error(`expected a ${SIGN_IN_CODE_LENGTH}-digit code`);
  }
  return String((Number(code) + 1) % 10 ** SIGN_IN_CODE_LENGTH).padStart(SIGN_IN_CODE_LENGTH, '0');
}

/**
 * A fixed code of the right length that no test issued, for requests whose
 * code must not reach a log line. Distinctive, so finding it anywhere is a
 * leak.
 */
export const UNISSUED_CODE = '4829137560'.slice(0, SIGN_IN_CODE_LENGTH);
if (UNISSUED_CODE.length !== SIGN_IN_CODE_LENGTH) {
  throw new Error(`UNISSUED_CODE does not have ${SIGN_IN_CODE_LENGTH} digits`);
}
