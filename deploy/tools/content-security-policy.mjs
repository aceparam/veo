// The member web app's content security policy (design decision 4), made from
// the export itself while the web image is built.
//
//   node deploy/tools/content-security-policy.mjs <export directory> <output file>
//
// The export's pages carry one small inline script, the same on every page.
// A policy that allows inline scripts in general would allow an injected one
// too, so the policy names that one script by the hash of its text and the
// browser refuses every other.
//
// This step reads every page of the export and stops the build when:
//
// - a page holds an inline script other than the one expected below, so an
//   upgrade of Expo that changes or adds one fails here, in the build, and
//   not in a member's browser;
// - a page loads a script from anywhere but the app's own origin, or carries
//   script in an attribute (`onclick=`, `javascript:`), neither of which the
//   policy would let run.
//
// The output file is one Caddy `header` line, imported by deploy/Caddyfile.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * The one inline script the export may contain, exactly as Expo Router writes
 * it: it tells the app's scripts that the page was rendered ahead of time.
 *
 * If a build fails because this changed, read the new script in the export
 * (`apps/member/dist/index.html` after `pnpm --filter @app/member export:web`),
 * make sure it is Expo's own and does nothing else, and only then change this
 * text to match. The hash in the policy follows from it.
 */
export const EXPECTED_INLINE_SCRIPT = 'globalThis.__EXPO_ROUTER_HYDRATE__=true;';

/**
 * Everything but the script source, in the order design decision 4 gives.
 * `style-src` allows inline styles because React Native for Web writes its
 * styles into the page; `'unsafe-eval'` is never added.
 */
const DIRECTIVES_AFTER_SCRIPTS = [
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

/** The policy could not be made, and why. */
export class PolicyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PolicyError';
  }
}

/** `sha256-...` as a policy writes the hash of an inline script. */
export function hashSource(scriptText) {
  return `sha256-${createHash('sha256').update(scriptText, 'utf8').digest('base64')}`;
}

const attributeOf = (tag, name) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]*))`, 'i')
    .exec(tag)
    ?.slice(1)
    .find((value) => value !== undefined);

/**
 * What one page says about scripts: the text of each inline script, and
 * everything the policy would refuse to run.
 */
export function scriptsOf(html) {
  const inline = [];
  const problems = [];

  const opened = html.match(/<script\b/gi)?.length ?? 0;
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  if (scripts.length !== opened) {
    problems.push('a <script> tag that could not be read to its end');
  }
  for (const [, attributes = '', text = ''] of scripts) {
    const source = attributeOf(`<script${attributes}>`, 'src');
    if (source === undefined) {
      inline.push(text);
    } else if (!source.startsWith('/') || source.startsWith('//')) {
      problems.push(`a script loaded from outside the app's own origin (${source})`);
    } else if (text.trim() !== '') {
      problems.push(`a script with both an address and text of its own (${source})`);
    }
  }

  // Script outside a <script> element. Text between tags is left out first,
  // so that words on a page cannot be mistaken for an attribute.
  const tags = html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').match(/<[^>]+>/g) ?? [];
  for (const tag of tags) {
    const handler = /\s(on[a-z]+)\s*=/i.exec(tag)?.[1];
    if (handler) problems.push(`script in an attribute (${handler})`);
    if (/=\s*["']?\s*javascript:/i.test(tag)) problems.push('a "javascript:" address');
  }
  return { inline, problems };
}

/** Every `.html` file in a directory and the directories under it. */
function pagesIn(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

/**
 * The policy for an export, as the value of the `Content-Security-Policy`
 * header. Throws a `PolicyError` naming each page and what is wrong with it.
 */
export function policyForExport(directory, expected = EXPECTED_INLINE_SCRIPT) {
  const pages = pagesIn(directory);
  if (pages.length === 0) {
    throw new PolicyError(`There is no page in ${directory}. Was the export built?`);
  }

  const failures = [];
  let inlineScriptFound = false;
  for (const page of pages) {
    const name = path.relative(directory, page);
    const { inline, problems } = scriptsOf(readFileSync(page, 'utf8'));
    for (const problem of problems) failures.push(`${name}: ${problem}`);
    for (const text of inline) {
      if (text === expected) {
        inlineScriptFound = true;
      } else {
        const shown = text.length > 120 ? `${text.slice(0, 120)}...` : text;
        failures.push(`${name}: an inline script that is not the expected one: ${shown}`);
      }
    }
  }
  if (failures.length > 0) {
    throw new PolicyError(
      [
        'The member export holds script that the content security policy does not allow:',
        ...failures.map((failure) => `- ${failure}`),
        'The only inline script allowed is the one written in deploy/tools/content-security-policy.mjs.',
        'If an upgrade changed it, read the new one before changing the expected text there.',
      ].join('\n'),
    );
  }

  const scriptSources = ["'self'", ...(inlineScriptFound ? [`'${hashSource(expected)}'`] : [])];
  return [
    "default-src 'self'",
    `script-src ${scriptSources.join(' ')}`,
    ...DIRECTIVES_AFTER_SCRIPTS,
  ].join('; ');
}

/** The policy as the line deploy/Caddyfile imports. */
export function caddyHeaderLine(policy) {
  // A double quote or a line break would end the value early. No policy made
  // here has either; this is the check that it stays so.
  if (/["\n\r{}]/.test(policy)) throw new PolicyError('The policy cannot be written as a header.');
  return [
    '# Made by deploy/tools/content-security-policy.mjs from the member export.',
    '# Do not edit: it is written again each time the web image is built.',
    `header Content-Security-Policy "${policy}"`,
    '',
  ].join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [directory, output] = process.argv.slice(2);
  if (directory === undefined || output === undefined) {
    console.error(
      'Usage: node deploy/tools/content-security-policy.mjs <export directory> <output file>',
    );
    process.exit(2);
  }
  try {
    const policy = policyForExport(directory);
    writeFileSync(output, caddyHeaderLine(policy));
    console.log(`Content security policy for the member app:\n${policy}`);
  } catch (error) {
    if (!(error instanceof PolicyError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}
