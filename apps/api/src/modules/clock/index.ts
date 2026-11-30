/**
 * The time now. Everything that depends on time asks a clock instead of
 * reading the system time itself, so a test can say what time it is and move
 * it forward without waiting.
 */
export type Clock = () => Date;

/** The clock the running service uses. */
export const systemClock: Clock = () => new Date();
