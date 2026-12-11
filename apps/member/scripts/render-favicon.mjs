// Renders the product's icon, apps/site/src/app/icon.svg (two overlapping
// circles, no letters), to the PNG the member web app's favicon is made from
// (`web.favicon` in app.json), so that the site and the app show one icon.
// Expo needs a PNG there, not an SVG.
//
//   pnpm --filter @app/member exec node scripts/render-favicon.mjs
//
// Run it again after changing the SVG, and commit both. It uses the Chromium
// Playwright installed for the tests and downloads nothing.
import { readFileSync } from 'node:fs';

import { chromium } from 'playwright-core';

const size = 96;
const svg = readFileSync(new URL('../../site/src/app/icon.svg', import.meta.url), 'utf8');
const output = new URL('../assets/favicon.png', import.meta.url);

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const source = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  await page.setContent(
    `<body style="margin:0"><img src="${source}" width="${size}" height="${size}" style="display:block"></body>`,
  );
  await page.locator('img').evaluate((image) => image.decode());
  await page.screenshot({ path: output.pathname, omitBackground: true });
} finally {
  await browser.close();
}
console.log(`Wrote ${output.pathname} (${size} by ${size}).`);
