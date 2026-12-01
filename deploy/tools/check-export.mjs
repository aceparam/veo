// What a finished static export is held to before it goes into the web image.
// Used by export-member.mjs and export-site.mjs.
//
// No message here repeats a setting's value: the image build prints what
// these say, and the deploy workflow's log is public.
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

/** A character as the code units a script's string stores it in. */
const codeUnitsOf = (character) => {
  const point = character.codePointAt(0);
  // Above the basic plane: the two halves it is stored as.
  return point > 0xffff ? [character.charCodeAt(0), character.charCodeAt(1)] : [point];
};
const hex = (number, width) => number.toString(16).padStart(width, '0');

/**
 * The ways a bundler may write a character outside printable ASCII inside a
 * string of a script. Seen in real member exports (2026-12-01): Metro writes
 * "ï" as `\xef`, so a name such as "Anaïs" is `Ana\xefs` in the script.
 */
const characterEscapes = [
  // `\u00ef`, and the two halves of a character above the basic plane.
  (character) =>
    codeUnitsOf(character)
      .map((unit) => `\\u${hex(unit, 4)}`)
      .join(''),
  // `\xef` where the character fits in two hexadecimal digits, `\u…` otherwise.
  (character) => {
    const point = character.codePointAt(0);
    return point <= 0xff
      ? `\\x${hex(point, 2)}`
      : codeUnitsOf(character)
          .map((unit) => `\\u${hex(unit, 4)}`)
          .join('');
  },
  // `\u{1f600}` for a character above the basic plane.
  (character) => {
    const point = character.codePointAt(0);
    return point > 0xffff ? `\\u{${hex(point, 1)}}` : `\\u${hex(point, 4)}`;
  },
];

/**
 * The ways a piece of text can be written inside a script: as it is, with
 * its apostrophes escaped, and with every character outside ASCII written
 * as an escape in each of the forms above, in lower or upper case.
 */
export function writtenForms(text) {
  const forms = new Set([text, text.replaceAll("'", "\\'")]);
  for (const form of [...forms]) {
    for (const escape of characterEscapes) {
      const escaped = [...form]
        .map((character) => (/[^\x20-\x7e]/.test(character) ? escape(character) : character))
        .join('');
      forms.add(escaped);
      // The hexadecimal digits in capitals: `\xEF`, `\u00EF`.
      forms.add(
        escaped.replace(
          /\\(x[0-9a-f]{2}|u[0-9a-f]{4}|u\{[0-9a-f]+\})/g,
          (escapeText) => `\\${escapeText.slice(1, 2)}${escapeText.slice(2).toUpperCase()}`,
        ),
      );
    }
  }
  return [...forms];
}

const asPattern = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Fails unless the export holds a value a setting gave it, however a bundler
 * wrote it. `setting` names the setting in the message; the value itself is
 * never repeated: this is printed where anyone can read it.
 *
 * With `key`, the value must be found as the value of that key of the
 * configuration compiled into the app (`"responsibleName":"…"`, written as
 * JSON inside a script, with its quotation marks escaped or not), and not
 * merely somewhere in a file: a short name could otherwise be found inside
 * any word.
 */
export function requireSettingReached(directory, setting, value, consequence, key) {
  const forms = writtenForms(value);
  const found =
    key === undefined
      ? forms.some((form) => filesContaining(directory, form).length > 0)
      : (() => {
          const pattern = new RegExp(
            `${asPattern(key)}\\\\?"\\s*:\\s*\\\\?"(?:${forms.map(asPattern).join('|')})\\\\?"`,
          );
          return textFilesIn(directory).some((file) =>
            pattern.test(readFileSync(path.join(directory, file), 'utf8')),
          );
        })();
  if (found) return;
  throw new ExportError(
    `The export in ${directory} does not hold the value of ${setting}. The setting did not reach the build that made it. ${consequence} Nothing is shipped from it.`,
  );
}

/**
 * A stretch of a message that would be found in a script as it is written:
 * the longest piece between two placeholders that holds no quotation mark,
 * apostrophe or backslash, which a bundler may write in another way.
 */
export function searchableStretch(message) {
  return message
    .split(/\{[A-Za-z]+\}|["'\u2019\\]/)
    .map((piece) => piece.trim())
    .reduce((longest, piece) => (piece.length > longest.length ? piece : longest), '');
}

/** The shortest stretch that is looked for: shorter ones are headings and labels. */
export const SEARCHABLE_LENGTH = 40;

/**
 * Fails if the export holds a sentence of the terms or of the privacy
 * notice. `wording` is the documents' own catalogue
 * (packages/i18n/src/documents/en.ts) and `ownWording` the product's
 * (packages/i18n/src/en.ts), which the app does carry: a stretch that a
 * screen says too, such as a purpose both name, is not looked for. The
 * member app links to the two documents and never shows them; their text is
 * longer than everything else the app says, and the app is already heavier
 * than its budget, so a change that makes the app import that catalogue
 * stops the build here.
 */
export function requireNoDocumentWording(directory, wording, ownWording) {
  const own = Object.values(ownWording);
  const found = [];
  let searched = 0;
  for (const [key, message] of Object.entries(wording)) {
    const stretch = searchableStretch(message);
    if (stretch.length < SEARCHABLE_LENGTH) continue;
    if (own.some((said) => said.includes(stretch))) continue;
    searched += 1;
    const files = filesContaining(directory, stretch);
    if (files.length > 0) found.push(`${key}: ${files.join(', ')}`);
  }
  if (searched === 0) {
    throw new ExportError(
      'There was no wording of the terms or the privacy notice to look for: the check on the export could not be made.',
    );
  }
  if (found.length > 0) {
    throw new ExportError(
      [
        `The export in ${directory} holds wording of the terms or the privacy notice:`,
        ...found.slice(0, 10).map((entry) => `- ${entry}`),
        ...(found.length > 10 ? [`- and ${String(found.length - 10)} more`] : []),
        'The member app links to the two documents and does not carry their text. Something it imports now reaches the documents\' catalogue; import wording from "@app/i18n" only.',
      ].join('\n'),
    );
  }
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

/**
 * What a person can read on a page: its title, its text, and the texts a
 * browser or a screen reader takes from attributes. Scripts and styles are
 * left out, and so is every address: a file name made of random letters
 * can spell anything.
 */
export function readableTextOf(html) {
  const spoken = [];
  const markup = html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  for (const [, , value] of markup.matchAll(
    /\s(content|alt|title|aria-label|placeholder)="([^"]*)"/gi,
  )) {
    spoken.push(value);
  }
  spoken.push(markup.replace(/<[^>]*>/g, ' '));
  return decodeEntities(spoken.join(' '));
}

/**
 * Text as a browser shows it: the references a page writes for characters
 * that would otherwise be markup (React writes an apostrophe as `&#x27;`)
 * turned back into those characters.
 */
export function decodeEntities(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
  return text.replace(
    /&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));/gi,
    (whole, hexadecimal, decimal, name) => {
      if (hexadecimal !== undefined) return String.fromCodePoint(Number.parseInt(hexadecimal, 16));
      if (decimal !== undefined) return String.fromCodePoint(Number.parseInt(decimal, 10));
      return named[name.toLowerCase()] ?? whole;
    },
  );
}

/**
 * Fails unless the site export has both documents' pages, each saying the
 * details of the person responsible as text a person reads, and each
 * presented as `draft` says: with the draft statement for an image built
 * for checks, and for a deployment's while a version is a draft; without it
 * for a deployment's that publishes them. `purpose` is named in a message.
 * `details` is a list of [setting, value]; no value is ever repeated in a
 * message.
 */
export function requireDocumentPages(
  directory,
  { pages, details, draftStatement, draft, purpose = 'checks' },
) {
  const problems = [];
  for (const page of pages) {
    const file = path.join(directory, page);
    if (!existsSync(file)) {
      problems.push(`there is no ${page}`);
      continue;
    }
    const text = readableTextOf(readFileSync(file, 'utf8'));
    for (const [setting, value] of details) {
      if (!text.includes(value)) problems.push(`${page} does not show the value of ${setting}`);
    }
    if (text.includes(draftStatement) !== draft) {
      problems.push(
        draft
          ? `${page} does not say that it is a draft, and this image is built for ${purpose === 'checks' ? 'checks' : 'a deployment while a version is a draft'}`
          : `${page} says that it is a draft, and this image is built for a deployment with no draft version`,
      );
    }
  }
  if (problems.length > 0) {
    throw new ExportError(
      [
        `The site export in ${directory} does not present the terms and the privacy notice as it should:`,
        ...problems.map((problem) => `- ${problem}`),
        'Nothing is shipped from it.',
      ].join('\n'),
    );
  }
}

/** Each `<meta name="…" content="…">` of a page, as [name, content], in the order written. */
export function metaElementsOf(html) {
  return [...html.matchAll(/<meta\b([^>]*)>/gi)].flatMap(([, attributes = '']) => {
    const name = /\sname="([^"]*)"/i.exec(attributes)?.[1];
    const content = /\scontent="([^"]*)"/i.exec(attributes)?.[1];
    return name === undefined || content === undefined
      ? []
      : [[decodeEntities(name), decodeEntities(content)]];
  });
}

/**
 * Fails unless each document's page says, in its two meta elements
 * (`documentPageMeta` in packages/i18n/src/documents/versions.ts), that it
 * is that document and that its text is at the version given: the version
 * the API beside these pages is told (settings.mjs). So a page served at a
 * document's address shows the text the API records agreement to (task 6.1
 * of add-terms-and-privacy-notice). `pages` maps a page's file to
 * `{ document, version }`; `meta` names the two elements. Versions are
 * public, so a message may name them.
 */
export function requireDocumentVersions(directory, pages, meta) {
  const problems = [];
  for (const [page, expected] of Object.entries(pages)) {
    const file = path.join(directory, page);
    if (!existsSync(file)) {
      problems.push(`there is no ${page}`);
      continue;
    }
    const elements = metaElementsOf(readFileSync(file, 'utf8'));
    for (const [name, wanted] of [
      [meta.document, expected.document],
      [meta.version, expected.version],
    ]) {
      const found = elements.filter(([each]) => each === name).map(([, content]) => content);
      if (found.length !== 1 || found[0] !== wanted) {
        problems.push(
          found.length === 0
            ? `${page} does not say its ${name}`
            : `${page} says its ${name} is ${found.join(' and ')}, and the API is told ${wanted}`,
        );
      }
    }
  }
  if (problems.length > 0) {
    throw new ExportError(
      [
        `The site export in ${directory} does not show the versions the API is told:`,
        ...problems.map((problem) => `- ${problem}`),
        'Nothing is shipped from it.',
      ].join('\n'),
    );
  }
}

/**
 * Fails unless the privacy notice's page names, as text a person reads, the
 * company that delivers the emails of the sender the API is told to use
 * (settings.mjs). The company's name is public.
 */
export function requireEmailCompanyNamed(directory, page, company) {
  const file = path.join(directory, page);
  const text = existsSync(file) ? readableTextOf(readFileSync(file, 'utf8')) : '';
  if (!asAWord(company).test(text)) {
    throw new ExportError(
      `${page} does not name ${company}, the company that delivers the emails of the sender the API is told to use. The privacy notice must name it. Nothing is shipped from it.`,
    );
  }
}

const asAWord = (name) =>
  new RegExp(`(?<![A-Za-z0-9])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'i');

/**
 * Fails unless the pages of the export say the name the deployment was given
 * and none says the name in the message catalogue, which is a codename and
 * what a page shows when the setting did not reach it. Neither name is in
 * the message: this is printed where anyone can read it.
 */
export function requireProductName(directory, productName, catalogueName) {
  const pages = filesIn(directory).filter((file) => file.endsWith('.html'));
  if (pages.length === 0) throw new ExportError(`There is no page in ${directory}.`);
  const texts = pages.map((page) => [
    page,
    readableTextOf(readFileSync(path.join(directory, page), 'utf8')),
  ]);

  const withTheDefault = texts.filter(([, text]) => asAWord(catalogueName).test(text));
  if (withTheDefault.length > 0) {
    throw new ExportError(
      `These pages show the name in the message catalogue, not the one in PRODUCT_NAME: ${withTheDefault.map(([page]) => page).join(', ')}. The setting did not reach the build that made them. Nothing is shipped from it.`,
    );
  }
  if (!texts.some(([, text]) => text.includes(productName))) {
    throw new ExportError(
      `No page in ${directory} shows the name in PRODUCT_NAME. The setting did not reach the build that made them. Nothing is shipped from it.`,
    );
  }
}
