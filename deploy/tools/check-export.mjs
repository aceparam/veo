// What a finished static export is held to before it goes into the web image.
// Used by export-member.mjs and export-site.mjs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** The export is not fit to ship, and why. */
export class ExportError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ExportError';
  }
}

const TEXT_FILE = /\.(html|js|mjs|css|json|txt|map|xml|webmanifest)$/;

/** Every file in a directory and the directories under it, as paths from the directory. */
export function filesIn(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)))
    .sort();
}

const textFilesIn = (directory) => filesIn(directory).filter((file) => TEXT_FILE.test(file));

/**
 * An address on a development machine: this machine or the Android
 * emulator's name for it, with a port (`localhost:3001`), or written as a web
 * address (`http://127.0.0.1`).
 *
 * The bare word "localhost" is not one. The scripts of both exports carry it
 * in code that has nothing to do with where they are served, and a domain
 * that ends in ".localhost" is what CI serves the production arrangement on.
 */
const DEVELOPMENT_ADDRESS =
  /(?<![A-Za-z0-9.-])(?:localhost|127\.0\.0\.1|0\.0\.0\.0|10\.0\.2\.2|\[::1\]):\d+|https?:\/\/(?:127\.0\.0\.1|0\.0\.0\.0|10\.0\.2\.2|\[::1\])/g;

/** Each development address in the export, as `file: address`. */
export function developmentAddressesIn(directory) {
  const found = [];
  for (const file of textFilesIn(directory)) {
    const text = readFileSync(path.join(directory, file), 'utf8');
    for (const match of new Set(text.match(DEVELOPMENT_ADDRESS) ?? [])) {
      found.push(`${file}: ${match}`);
    }
  }
  return found;
}

/** The text files of the export that contain a piece of text. */
export function filesContaining(directory, text) {
  return textFilesIn(directory).filter((file) =>
    readFileSync(path.join(directory, file), 'utf8').includes(text),
  );
}

/** Fails if anything in the export points at a development machine. */
export function requireNoDevelopmentAddress(directory) {
  const found = developmentAddressesIn(directory);
  if (found.length > 0) {
    throw new ExportError(
      [
        `The export in ${directory} holds the address of a development machine:`,
        ...found.map((entry) => `- ${entry}`),
        'It was built with a development setting. Nothing is shipped from it.',
      ].join('\n'),
    );
  }
}

/**
 * Fails if the export has a robots.txt. The pilot is kept out of search
 * engines by a header and a tag on every page, which a crawler only sees if
 * it is allowed to fetch the page, so a file that forbids crawling would undo
 * both (design decision 4). Neither export has any use for one.
 */
export function requireNoRobotsFile(directory) {
  if (existsSync(path.join(directory, 'robots.txt'))) {
    throw new ExportError(
      `The export in ${directory} has a robots.txt. A crawler that is told not to fetch a page never sees the instruction not to index it; remove the file.`,
    );
  }
}

/**
 * Fails unless every page of the export tells search engines not to index it.
 * A page may say so more than once (Next.js adds a tag of its own to the
 * not-found page); every tag it carries must say it.
 */
export function requireEveryPageNotIndexable(directory) {
  const pages = filesIn(directory).filter((file) => file.endsWith('.html'));
  if (pages.length === 0) throw new ExportError(`There is no page in ${directory}.`);
  const indexable = pages.filter((page) => {
    const html = readFileSync(path.join(directory, page), 'utf8');
    const tags = [...html.matchAll(/<meta\s+name="robots"\s+content="([^"]*)"/gi)];
    return tags.length === 0 || !tags.every(([, content = '']) => /\bnoindex\b/.test(content));
  });
  if (indexable.length > 0) {
    throw new ExportError(
      `These pages do not tell search engines to stay away: ${indexable.join(', ')}. The pilot must not be indexed.`,
    );
  }
}
