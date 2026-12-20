// Builds the clickable demo of the member app for the Pages preview.
//
//   node scripts/build-demo.mjs
//
// SITE_BASE_PATH is the path prefix the public site's preview is served under,
// as for the site's `build:preview`: "/<repository>" on GitHub Pages, and
// "/preview" when it is not set. The demo is then served at
// <prefix>/demo/: a plain start page there, and the app under
// <prefix>/demo/app/. Everything is written to build/demo-pages/, whose
// contents go into the preview's demo/ directory.
//
// The app is the normal app around the demo's layout (demo/app/_layout.tsx),
// whose every call is answered in the browser (demo/fakeApi.ts). This script
// is the only thing that sets the build setting that makes `demo/app` the
// router's root (app.config.ts). The export then gets, on every page, a
// content security policy that allows no connection at all and no script
// but the app's own files and Expo's one known inline script, as the
// deployment's policy for the member app does (deploy/tools/
// content-security-policy.mjs); the build stops on any other inline script.
// See "The demo on the Pages preview" in README.md.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { policyForExport } from '../../../deploy/tools/content-security-policy.mjs';
import { demoEn } from '../../../packages/i18n/src/demo/en.ts';
import {
  DEMO_API_BASE_URL,
  DEMO_APP_DIRECTORY,
  DEMO_BUILD_SETTING,
  DEMO_CONTACT_EMAIL,
  DEMO_CONTACT_REPLY_DAYS,
  DEMO_DIRECTORY,
  DEMO_SAMPLE_EMAIL,
  DEMO_SITE_BASE_PATH_SETTING,
  demoAppPath,
  siteBasePathProblem,
} from '../demo/settings.ts';
import { demoStateById, demoStateGroups, demoStateHref, demoStates } from '../demo/states.ts';

const MEMBER_DIRECTORY = path.join(import.meta.dirname, '..');
export const DEMO_OUTPUT_DIRECTORY = path.join(MEMBER_DIRECTORY, 'build', 'demo-pages');

/** The instruction to search engines every page of the demo carries. */
const ROBOTS = '<meta name="robots" content="noindex, nofollow"/>';

/**
 * The deployment's policy for the member app, made from this export, with
 * two changes for a page that is a demo on a static host: no connection is
 * allowed at all, since the demo answers its calls in the page, and
 * `frame-ancestors`, which a browser ignores in a page's own policy and
 * complains about, is left out. A static host cannot send the policy as a
 * header, so it goes into each page.
 */
function demoPolicy(appDirectory) {
  return policyForExport(appDirectory)
    .split('; ')
    .filter((directive) => !directive.startsWith('frame-ancestors'))
    .map((directive) => (directive.startsWith('connect-src') ? "connect-src 'none'" : directive))
    .join('; ');
}

const escapeHtml = (text) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** Every `.html` file under a directory. */
function pagesIn(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/**
 * The start page at <prefix>/demo/: plain HTML, no script, wording from
 * @app/i18n/demo. What the demo is, "Start the demo", and the screen index:
 * a link to every state in demo/states.ts, each with a line saying what it
 * shows, grouped under headings, the profiles preview last. Then the
 * public site's pages. Laid out for a phone first: one column, tap targets
 * at least 44 CSS pixels high, and the notch and home bar of an iPhone
 * kept clear (`viewport-fit=cover` with the safe-area insets).
 */
function startPage(siteBasePath) {
  const app = demoAppPath(siteBasePath);
  const values = { email: DEMO_SAMPLE_EMAIL, contactAddress: DEMO_CONTACT_EMAIL };
  const t = (key) => {
    const message = demoEn[key];
    if (message === undefined) throw new Error(`The demo's wording has no "${key}".`);
    return escapeHtml(
      message.replaceAll(/\{(\w+)\}/g, (_all, name) => values[name] ?? `{${name}}`),
    );
  };
  const link = (href, key) => `<a href="${escapeHtml(href)}">${t(key)}</a>`;
  const start = demoStateById('start');
  if (start === undefined) throw new Error('demo/states.ts has no "start" state.');

  const entry = (state) => `<li id="state-${state.id}">
<a href="${escapeHtml(demoStateHref(app, state))}">${t(`demo.state.${state.id}.label`)}</a>
<span class="about">${t(`demo.state.${state.id}.about`)}</span>
</li>`;
  const group = (name) => {
    const entries = demoStates.filter((state) => state.group === name).map(entry);
    const about = name === 'profiles' ? `\n<p>${t('demo.start.group.profiles.about')}</p>` : '';
    return `<section aria-labelledby="group-${name}" class="group${name === 'profiles' ? ' preview' : ''}">
<h3 id="group-${name}">${t(`demo.start.group.${name}`)}</h3>${about}
<ul class="index">
${entries.join('\n')}
</ul>
</section>`;
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"/>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
${ROBOTS}
<title>${t('demo.start.pageTitle')}</title>
<style>
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body { margin: 0; font-family: system-ui, -apple-system, sans-serif; font-size: 1.125rem; line-height: 1.55; color: #1F2933; background: #FFFFFF; overflow-wrap: break-word; }
.banner { background: #0B5CAD; color: #FFFFFF; font-weight: 600; padding: max(0.5rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) 0.5rem max(1rem, env(safe-area-inset-left)); }
main { max-width: 40rem; margin: 0 auto; padding: 1.5rem max(1rem, env(safe-area-inset-right)) max(3rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left)); }
h1 { font-size: 1.75rem; line-height: 1.3; margin: 0 0 1rem; }
h2 { font-size: 1.375rem; line-height: 1.3; margin: 2.5rem 0 0.5rem; }
h3 { font-size: 1.125rem; line-height: 1.3; margin: 2rem 0 0.25rem; }
a { color: #0B5CAD; }
a.start { display: inline-flex; align-items: center; min-height: 2.75rem; margin: 0.5rem 0; padding: 0.625rem 1.25rem; background: #0B5CAD; color: #FFFFFF; font-weight: 600; text-decoration: none; border-radius: 0.5rem; }
a:focus-visible { outline: 3px solid #1F2933; outline-offset: 3px; }
ul { padding-left: 1.25rem; }
li { margin: 0.75rem 0; }
ul.index { list-style: none; padding: 0; margin: 0.5rem 0 0; }
ul.index li { margin: 0; padding: 0.375rem 0; border-top: 1px solid #D5DBE1; }
ul.index a, ul.site a { display: flex; align-items: center; min-height: 2.75rem; font-weight: 600; }
ul.site { list-style: none; padding: 0; }
ul.site li { margin: 0; }
.about { display: block; color: #3E4C59; font-size: 1rem; padding-bottom: 0.25rem; }
.preview { border-left: 4px solid #8A5A00; padding-left: 0.75rem; }
.preview h3 { margin-top: 1.5rem; }
</style>
</head>
<body>
<header class="banner">${t('demo.banner')}</header>
<main>
<h1>${t('demo.start.title')}</h1>
<p>${t('demo.start.intro')}</p>
<p><a class="start" href="${escapeHtml(demoStateHref(app, start))}">${t('demo.start.begin')}</a><br/>${t('demo.start.beginHint')}</p>
<p>${t('demo.start.addresses')}</p>
<h2 id="index">${t('demo.start.index.title')}</h2>
<p>${t('demo.start.index.intro')}</p>
${demoStateGroups.map(group).join('\n')}
<h2>${t('demo.start.site.title')}</h2>
<ul class="site">
<li>${link(`${siteBasePath}/`, 'demo.start.preview')}</li>
<li>${link(`${siteBasePath}/terms`, 'demo.start.terms')}</li>
<li>${link(`${siteBasePath}/privacy`, 'demo.start.privacy')}</li>
</ul>
</main>
</body>
</html>
`;
}

function main() {
  const siteBasePath = process.env.SITE_BASE_PATH ?? '/preview';
  const problem = siteBasePathProblem(siteBasePath);
  if (problem) {
    console.error(`SITE_BASE_PATH ${problem}`);
    return 1;
  }
  const appDirectory = path.join(DEMO_OUTPUT_DIRECTORY, DEMO_APP_DIRECTORY);
  rmSync(DEMO_OUTPUT_DIRECTORY, { recursive: true, force: true });
  mkdirSync(DEMO_OUTPUT_DIRECTORY, { recursive: true });

  // Neither a deployment's names nor anything a developer's .env holds may
  // reach a public demo: every setting is given here, and the two names are
  // removed, so the demo shows the codename and the placeholder.
  const environment = { ...process.env };
  delete environment.PRODUCT_NAME;
  delete environment.RESPONSIBLE_PERSON_NAME;

  // The bundler keeps what it compiled, and what it keeps does not know that
  // this build has another router root (deploy/tools/export-member.mjs says
  // the same of a name). A store of its own keeps the demo out of every
  // other export's store, and theirs out of this one.
  const store = mkdtempSync(path.join(tmpdir(), 'member-demo-'));
  const expo = path.join(MEMBER_DIRECTORY, 'node_modules', 'expo', 'bin', 'cli');
  let built;
  try {
    built = spawnSync(
      process.execPath,
      [expo, 'export', '--platform', 'web', '--output-dir', appDirectory],
      {
        cwd: MEMBER_DIRECTORY,
        env: {
          ...environment,
          [DEMO_BUILD_SETTING]: '1',
          [DEMO_SITE_BASE_PATH_SETTING]: siteBasePath,
          EXPO_PUBLIC_API_BASE_URL: DEMO_API_BASE_URL,
          EXPO_PUBLIC_CONTACT_EMAIL: DEMO_CONTACT_EMAIL,
          EXPO_PUBLIC_CONTACT_REPLY_DAYS: String(DEMO_CONTACT_REPLY_DAYS),
          EXPO_PUBLIC_ANDROID_STORE_URL: '',
          EXPO_PUBLIC_IOS_STORE_URL: '',
          EXPO_METRO_CACHE_OUTPUT_DIR: store,
          EXPO_NO_TELEMETRY: '1',
          CI: '1',
        },
        stdio: 'inherit',
      },
    );
  } finally {
    rmSync(store, { recursive: true, force: true });
  }
  if (built.error) throw built.error;
  if (built.status !== 0) {
    console.error(`The demo export failed with exit status ${String(built.status)}.`);
    return 1;
  }

  const policy = demoPolicy(appDirectory);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}"/>`;
  const pages = pagesIn(appDirectory);
  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    const name = path.relative(DEMO_OUTPUT_DIRECTORY, page);
    if (!html.includes(ROBOTS)) {
      console.error(`${name} does not tell search engines to stay away.`);
      return 1;
    }
    // Straight after the character set, before anything the policy governs.
    const withPolicy = html.replace(/<meta charSet="utf-8"\/>/i, (charset) => `${charset}${meta}`);
    if (withPolicy === html) {
      console.error(`${name} has no character set to put the content security policy after.`);
      return 1;
    }
    writeFileSync(page, withPolicy);
  }
  // The demo's band is in the export, so this is the demo and not the normal
  // app. Looked for after the dash, which a bundler may write as an escape.
  const banner = demoEn['demo.banner'].split('—')[1]?.trim() ?? '';
  const scripts = readdirSync(appDirectory, { recursive: true, encoding: 'utf8' }).filter((file) =>
    file.endsWith('.js'),
  );
  if (
    !scripts.some((file) => readFileSync(path.join(appDirectory, file), 'utf8').includes(banner))
  ) {
    console.error('The demo export does not hold the demo band. Was the demo layout used?');
    return 1;
  }

  writeFileSync(path.join(DEMO_OUTPUT_DIRECTORY, 'index.html'), startPage(siteBasePath));
  console.log(
    `The demo is in ${DEMO_OUTPUT_DIRECTORY}, for ${siteBasePath}/${DEMO_DIRECTORY}/ (${pages.length + 1} pages).`,
  );
  return 0;
}

process.exitCode = main();
