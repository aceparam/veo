export type LogLevel = 'info' | 'warn' | 'error';

/**
 * Extra values on a log line. Only plain values are accepted, so a request,
 * its headers or any other object cannot be written to the log by accident.
 */
export type LogFields = Readonly<Record<string, string | number | boolean | null>>;

export interface Logger {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

export type LogWriter = (line: string) => void;

const writeToStandardOutput: LogWriter = (line) => {
  process.stdout.write(`${line}\n`);
};

/**
 * Creates the structured logger: one JSON object per line with `level`,
 * `time`, `event` and the fields given by the caller.
 *
 * Personal data does not belong in the log. In particular nothing here adds
 * an IP address, a device identifier or request headers, and callers must not
 * pass them (design decision 7).
 */
export function createLogger(write: LogWriter = writeToStandardOutput): Logger {
  const log = (level: LogLevel, event: string, fields: LogFields = {}) => {
    write(JSON.stringify({ level, time: new Date().toISOString(), event, ...fields }));
  };
  return {
    info: (event, fields) => log('info', event, fields),
    warn: (event, fields) => log('warn', event, fields),
    error: (event, fields) => log('error', event, fields),
  };
}
