import { expect, test } from '@playwright/test';

import { pages } from './support/pages';

// Spec: public-site, "No personal data collected".

for (const { name, path } of pages) {
  test(`loading the ${name} sets no cookie and contacts no third-party host`, async ({
    page,
    context,
    baseURL,
  }) => {
    const siteHost = new URL(baseURL ?? '').host;
    const requestedUrls: string[] = [];
    const cookieHeaders: string[] = [];

    context.on('request', (request) => requestedUrls.push(request.url()));
    context.on('response', (response) => {
      void response.headerValue('set-cookie').then((value) => {
        if (value !== null) cookieHeaders.push(`${response.url()}: ${value}`);
      });
    });

    await page.goto(path, { waitUntil: 'networkidle' });
    // Give anything scheduled after load (a late beacon, a lazy script) the
    // chance to fire, then wait for the network to settle again.
    await page.mouse.move(200, 200);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(1000);
    await page.waitForLoadState('networkidle');

    // `data:` and similar URLs never leave the browser.
    const networkUrls = requestedUrls.filter((url) => /^(https?|wss?):/.test(url));
    expect(networkUrls.length).toBeGreaterThan(0);
    const thirdParty = networkUrls.filter((url) => new URL(url).host !== siteHost);
    expect(thirdParty, 'requests to a host other than the site').toEqual([]);

    expect(cookieHeaders, 'responses with a Set-Cookie header').toEqual([]);
    expect(await context.cookies(), 'cookies in the browser').toEqual([]);

    const stored = await page.evaluate(() => ({
      cookie: document.cookie,
      localStorage: Object.keys(window.localStorage),
      sessionStorage: Object.keys(window.sessionStorage),
    }));
    expect(stored).toEqual({ cookie: '', localStorage: [], sessionStorage: [] });

    // Every script comes from the site itself, and nothing asks for input.
    const scriptHosts = await page
      .locator('script[src]')
      .evaluateAll((scripts) =>
        scripts.map((script) => new URL((script as HTMLScriptElement).src).host),
      );
    expect(scriptHosts.filter((host) => host !== siteHost)).toEqual([]);
    await expect(page.locator('form, input, textarea, select')).toHaveCount(0);
  });
}
