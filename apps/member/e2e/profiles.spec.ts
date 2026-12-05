// Tasks 3.1 to 3.5 of add-member-profiles, in a browser at desktop and phone
// size: the "Your profile" screen, the members list and one profile, the
// switch, what WCAG 2.2 AA asks of the three screens beyond what every
// screen is held to (phone-width, accessibility and text-size specs run over
// them too, through `profileScreens`), the list's speed with 500 members,
// and member text shown only as text. Every name is made up.
import path from 'node:path';

import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import type { StubApiOptions, StubProfile } from './support/api';
import { answers, currentDocuments, otherProfiles, stubApi } from './support/api';
import { watchForProblems } from './support/problems';
import { agreementBox, button, link, ownProfile, press, profileField } from './support/screens';
import { t } from './support/wording';

const on: StubApiOptions = { profilesOn: true, others: otherProfiles };

async function openProfile(page: Page, options: StubApiOptions = on) {
  const api = await stubApi(page, options);
  await page.goto('/profile');
  await expect(page.getByTestId('profile-screen')).toBeVisible();
  return api;
}

/** Whether the page or its scrolling area scrolls sideways. */
function scrollsSideways(page: Page, testId: string) {
  return page.evaluate((id) => {
    const scroller = document
      .querySelector(`[data-testid="${id}"]`)!
      .querySelector('[data-testid="screen-scroll"]')!;
    return (
      document.documentElement.scrollWidth > document.documentElement.clientWidth ||
      scroller.scrollWidth > scroller.clientWidth
    );
  }, testId);
}

/** `count` made-up profiles, in the list's order. */
function manyProfiles(count: number): StubProfile[] {
  return Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(3, '0');
    return {
      id: `p-${number}`,
      displayName: `Member ${number}`,
      ...(index % 2 === 0 ? { formerEmployer: `Example Employer ${number}` } : {}),
      ...(index % 3 === 0 ? { yearLeft: 2000 + (index % 26) } : {}),
    };
  });
}

/** The names of the entries drawn at the list's display, top to bottom. */
function namesAtDisplay(scroller: Locator) {
  return scroller.evaluate((element) => {
    const view = element.getBoundingClientRect();
    return [...element.querySelectorAll<HTMLElement>('[data-testid="member-entry"]')]
      .filter((entry) => {
        const box = entry.getBoundingClientRect();
        return box.bottom > view.top && box.top < view.bottom;
      })
      .map((entry) => entry.innerText.split('\n')[0]);
  });
}

/**
 * Checks, once and without waiting, that the list shows the entry of the
 * member called `name` at its display together with the entries around it.
 */
async function expectDrawnAround(scroller: Locator, name: string) {
  const shown = await namesAtDisplay(scroller);
  expect(shown, 'drawn at once where it was left').toContain(name);
  expect(shown.length, 'entries drawn at once around it').toBeGreaterThan(2);
}

/**
 * Whether the list has drawn the lowest fifth of its display (or is at its
 * end): after a scroll of four fifths of a screen, that part was beyond the
 * display before, so the entries between are drawn too.
 */
function lowerEdgeDrawn(scroller: Locator) {
  return scroller.evaluate((element) => {
    const view = element.getBoundingClientRect();
    const lowerFifth = view.bottom - view.height / 5;
    const atEnd = element.scrollTop + element.clientHeight >= element.scrollHeight - 1;
    return (
      atEnd ||
      [...element.querySelectorAll('[data-testid="member-entry"]')].some((entry) => {
        const box = entry.getBoundingClientRect();
        return box.top < view.bottom && box.bottom > lowerFifth;
      })
    );
  });
}

test.describe('profiles switched off', () => {
  test('show no profile control, take each profile address home, and ask nothing about profiles', async ({
    page,
  }) => {
    const api = await stubApi(page);
    await page.goto('/');
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(link(page, t('member.home.profile'))).toHaveCount(0);
    await expect(link(page, t('member.home.members'))).toHaveCount(0);

    for (const path of ['/profile', '/members']) {
      await page.goto(path);
      await expect(page.getByTestId('home-screen')).toBeVisible();
      await expect(page).toHaveURL('/');
    }
    await page.goto('/account');
    await expect(page.getByTestId('account-screen')).toBeVisible();
    await expect(page.getByTestId('profile-link')).toHaveCount(0);
    expect(api.routesAsked().filter((route) => /profile|members/.test(route))).toEqual([]);
  });

  test('"Switched off while the app is open": the list answered not_available drops every control and goes home', async ({
    page,
  }) => {
    const api = await stubApi(page, on);
    await page.goto('/');
    await expect(link(page, t('member.home.members'))).toBeVisible();
    api.switchProfilesOff();

    await press(page, link(page, t('member.home.members')));

    await expect.poll(() => api.requestsTo('GET /v1/members').length).toBe(1);
    await expect(page).toHaveURL('/');
    await expect(page.getByTestId('home-screen')).toBeVisible();
    await expect(link(page, t('member.home.members'))).toHaveCount(0);
    await expect(link(page, t('member.home.profile'))).toHaveCount(0);
    expect(api.requestsTo('GET /v1/members')).toHaveLength(1);
  });
});

test.describe('"Your profile"', () => {
  test('is created, edited and deleted using only the keyboard, with "Saved" and "Deleted" announced', async ({
    page,
  }) => {
    const problems = watchForProblems(page, { expectRefusals: true });
    const api = await openProfile(page);
    const status = page.getByRole('status');

    await profileField(page, 'displayName').focus();
    await page.keyboard.type('Asha Rao');
    await page.keyboard.press('Tab');
    await expect(profileField(page, 'formerEmployer')).toBeFocused();
    await page.keyboard.type('Example Bank');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(profileField(page, 'yearLeft')).toBeFocused();
    await page.keyboard.type('2019');
    // Before the box, the rules in the terms and the privacy notice.
    await page.keyboard.press('Tab');
    await expect(link(page, t('member.profile.agreement.rulesLink'))).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(link(page, t('member.profile.agreement.noticeLink'))).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(agreementBox(page)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(agreementBox(page)).toBeChecked();

    await button(page, t('member.profile.save')).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('profile-notice')).toHaveText(t('member.profile.saved'));
    await expect(status).toHaveText(t('member.profile.saved'));
    expect(
      api.requestsTo('PUT /v1/profile').map((request) => request.postDataJSON() as unknown),
    ).toEqual([
      {
        displayName: 'Asha Rao',
        formerEmployer: 'Example Bank',
        role: null,
        yearLeft: 2019,
        agreement: {
          terms: currentDocuments.terms.version,
          privacyNotice: currentDocuments.privacyNotice.version,
        },
      },
    ]);
    // Agreed: the box has gone.
    await expect(page.getByRole('checkbox')).toHaveCount(0);

    // Editing.
    await profileField(page, 'role').focus();
    await page.keyboard.type('Engineer');
    await button(page, t('member.profile.save')).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => api.requestsTo('PUT /v1/profile').length).toBe(2);
    expect(api.requestsTo('PUT /v1/profile')[1]?.postDataJSON()).not.toHaveProperty('agreement');

    // Deleting asks first.
    await button(page, t('member.profile.delete')).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('delete-profile-confirmation')).toBeVisible();
    await expect(button(page, t('member.profile.deleteConfirm.yes'))).toBeInViewport();
    await button(page, t('member.profile.deleteConfirm.yes')).focus();
    await page.keyboard.press('Enter');
    await expect(status).toHaveText(t('member.profile.deleted'));
    await expect(page.getByTestId('profile-notice')).toHaveText(t('member.profile.deleted'));
    expect(api.requestsTo('DELETE /v1/profile')).toHaveLength(1);
    await expect(profileField(page, 'displayName')).toHaveValue('');
    await expect(agreementBox(page)).not.toBeChecked();
    expect(problems).toEqual([]);
  });

  test('says what is wrong in text beside the field, moves focus to it, and announces it, keeping what was typed', async ({
    page,
  }) => {
    const api = await openProfile(page);
    await profileField(page, 'displayName').fill('Asha Rao');
    await profileField(page, 'role').fill('r'.repeat(81));
    await profileField(page, 'yearLeft').fill('2999');
    await press(page, agreementBox(page));
    await press(page, button(page, t('member.profile.save')));

    const tooLong = t('member.profile.error.tooLong', { max: 80 });
    await expect(page.getByTestId('profile-role-field-error')).toHaveText(tooLong);
    await expect(profileField(page, 'role')).toBeFocused();
    await expect(profileField(page, 'role')).toHaveAttribute('aria-invalid', 'true');
    await expect(profileField(page, 'role')).toHaveAccessibleDescription(
      new RegExp(tooLong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    );
    await expect(page.getByTestId('profile-yearLeft-field-error')).toBeVisible();
    await expect(page.getByRole('status')).toContainText(tooLong);
    await expect(profileField(page, 'displayName')).toHaveValue('Asha Rao');
    await expect(agreementBox(page)).toBeChecked();
    expect(api.requestsTo('PUT /v1/profile')).toEqual([]);
  });

  test('keeps the field at fault in view when the keyboard takes half the display', async ({
    page,
  }) => {
    await openProfile(page);
    const { width } = page.viewportSize()!;
    // What an on-screen keyboard does in Chrome on Android.
    await page.setViewportSize({ width, height: 320 });
    await profileField(page, 'role').fill('r'.repeat(81));
    await profileField(page, 'displayName').fill('Asha Rao');
    await button(page, t('member.profile.save')).scrollIntoViewIfNeeded();
    await press(page, button(page, t('member.profile.save')));

    await expect(profileField(page, 'role')).toBeFocused();
    await expect(profileField(page, 'role')).toBeInViewport({ ratio: 1 });
  });

  test('"No network while saving": says so, and keeps everything typed and ticked', async ({
    page,
  }) => {
    const api = await openProfile(page);
    await profileField(page, 'displayName').fill('Asha Rao');
    await press(page, agreementBox(page));
    api.on('PUT /v1/profile', answers.noNetwork());
    await press(page, button(page, t('member.profile.save')));

    await expect(page.getByTestId('profile-problem')).toHaveText(t('member.cannotConnect.body'));
    await expect(profileField(page, 'displayName')).toHaveValue('Asha Rao');
    await expect(agreementBox(page)).toBeChecked();
    expect(api.ownProfile).toBeNull();
  });

  test('saves in a browser without Intl.Segmenter (Firefox before 125, Safari before 14.1), leaving the count to the service', async ({
    page,
  }) => {
    // Task 2.8 of add-member-profiles. Taken away before the app's scripts run.
    await page.addInitScript(() => {
      delete (Intl as { Segmenter?: unknown }).Segmenter;
    });
    const problems = watchForProblems(page);
    const api = await openProfile(page);
    expect(await page.evaluate(() => 'Segmenter' in Intl)).toBe(false);
    // 60 characters as people see them, and more than 60 code points: the
    // service accepts it, so the app must not refuse it by counting code points.
    const name = 'कि'.repeat(60);
    await profileField(page, 'displayName').fill(name);
    await press(page, agreementBox(page));
    await press(page, button(page, t('member.profile.save')));

    await expect(page.getByTestId('profile-notice')).toHaveText(t('member.profile.saved'));
    expect(
      api
        .requestsTo('PUT /v1/profile')
        .map((request) => (request.postDataJSON() as { displayName: string }).displayName),
    ).toEqual([name]);
    // What every browser can check alike is still checked before sending.
    await profileField(page, 'displayName').fill('Asha\u202eRao');
    await press(page, button(page, t('member.profile.save')));
    await expect(page.getByTestId('profile-displayName-field-error')).toHaveText(
      t('member.profile.error.notAllowedCharacter'),
    );
    expect(api.requestsTo('PUT /v1/profile')).toHaveLength(1);
    expect(problems).toEqual([]);
  });

  test('"Session ended while editing": goes to sign in, without claiming the profile was saved', async ({
    page,
  }) => {
    const api = await openProfile(page);
    await profileField(page, 'displayName').fill('Asha Rao');
    await press(page, agreementBox(page));
    api.endSession();
    await press(page, button(page, t('member.profile.save')));

    await expect(page.getByTestId('sign-in-again')).toBeVisible();
    await expect(page.getByTestId('profile-notice')).toHaveCount(0);
  });

  test('gives the name field the input purpose "name", and the others none a device could fill wrongly', async ({
    page,
  }) => {
    await openProfile(page);
    await expect(profileField(page, 'displayName')).toHaveAttribute('autocomplete', 'name');
    for (const key of ['formerEmployer', 'role', 'yearLeft'] as const) {
      await expect(profileField(page, key)).toHaveAttribute('autocomplete', 'off');
    }
    await expect(profileField(page, 'yearLeft')).toHaveAttribute('inputmode', 'numeric');
  });

  test('keeps nothing in the browser’s storage', async ({ page }) => {
    await openProfile(page, { ...on, ownProfile });
    await press(page, button(page, t('member.profile.save')));
    await expect(page.getByTestId('profile-notice')).toBeVisible();

    const stored = await page.evaluate(async () => ({
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
      databases: (await indexedDB.databases()).map(({ name }) => name),
      cookie: document.cookie,
    }));
    expect(stored).toEqual({ local: [], session: [], databases: [], cookie: '' });
  });
});

test.describe('the three screens at 320 CSS pixels and with wider text spacing (WCAG 1.4.10, 1.4.12)', () => {
  const screensToCheck: {
    name: string;
    path: string;
    open?: string;
    testId: string;
    options: StubApiOptions;
  }[] = [
    { name: 'your profile', path: '/profile', testId: 'profile-screen', options: on },
    { name: 'members', path: '/members', testId: 'members-screen', options: on },
    {
      name: 'one profile',
      path: '/members',
      open: 'Deepa Nair',
      testId: 'member-profile-screen',
      options: on,
    },
  ];

  for (const screen of screensToCheck) {
    test(`${screen.name} reflows with nothing cut off`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      // The spacing WCAG 1.4.12 says a person may set: none of it may make
      // content overlap, scroll sideways or be cut off.
      await page.addInitScript(() => {
        const style = () => {
          const sheet = document.createElement('style');
          sheet.textContent =
            '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } [dir="auto"] { margin-bottom: 2em !important; }';
          document.head.appendChild(sheet);
        };
        if (document.head) style();
        else document.addEventListener('DOMContentLoaded', style);
      });
      await stubApi(page, screen.options);
      await page.goto(screen.path);
      // A profile is opened from the list: the static server of these tests
      // serves no page at a profile's own address (that is task 3.6).
      if (screen.open)
        await press(page, page.getByRole('link', { name: new RegExp(`^${screen.open}`) }));
      await expect(page.getByTestId(screen.testId)).toBeVisible();
      await expect(page.getByTestId(screen.testId).locator('[dir="auto"]').first()).toBeVisible();

      expect(await scrollsSideways(page, screen.testId)).toBe(false);
      const cutOff = await page.evaluate((id) => {
        const shown = document.querySelector(`[data-testid="${id}"]`)!;
        return [...shown.querySelectorAll<HTMLElement>('[dir="auto"]:not(input)')]
          .filter(
            (element) =>
              element.scrollWidth > element.clientWidth + 1 ||
              element.scrollHeight > element.clientHeight + 1 ||
              element.getBoundingClientRect().right > window.innerWidth,
          )
          .map((element) => element.textContent);
      }, screen.testId);
      expect(cutOff).toEqual([]);
    });
  }
});

test.describe('the members list', () => {
  test('"Back from a profile": shows the list again where it was left, without loading it or the page again', async ({
    page,
  }) => {
    const api = await stubApi(page, { profilesOn: true, others: manyProfiles(500) });
    await page.goto('/members');
    await expect(page.getByTestId('members-count')).toHaveText(
      t('member.members.count.many', { count: 500 }),
    );
    await page.evaluate(() => {
      (window as unknown as { notReloaded: boolean }).notReloaded = true;
    });

    // Down to the 200th member, scrolling as a person would: most of a
    // screenful at a time, each time once the entries now at the display are
    // drawn, until the 200th is at the display. The list draws entries in
    // batches up to a few screens beyond the display and drops them again as
    // it catches up, so an entry that is drawn may be one nobody can see yet,
    // and one about to go.
    const scroller = page.getByTestId('members-screen').getByTestId('screen-scroll');
    // A list still measuring its entries can move by more than was scrolled,
    // past the 200th; then it scrolls back up, by a smaller step.
    for (let step = 0; ; step += 1) {
      await expect.poll(async () => (await namesAtDisplay(scroller)).length).toBeGreaterThan(0);
      const shown = await namesAtDisplay(scroller);
      if (shown.includes('Member 200')) break;
      expect(step, `screenfuls scrolled; last at the display: ${shown.join(', ')}`).toBeLessThan(
        200,
      );
      const passed = shown.every((name) => Number(name?.replace('Member ', '')) > 200);
      await scroller.evaluate(
        (element, up) => element.scrollBy(0, element.clientHeight * (up ? -0.4 : 0.8)),
        passed,
      );
      await expect.poll(() => lowerEdgeDrawn(scroller)).toBe(true);
    }
    const target = page.getByRole('link', { name: /^Member 200\b/ });
    await expect(target).toBeInViewport();
    await target.scrollIntoViewIfNeeded();
    await press(page, target);
    await expect(page.getByTestId('member-profile-screen')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Member 200' })).toBeVisible();
    // Some browsers send the hidden list a scroll event while the profile is
    // shown; the list must still be drawn at its place when shown again.
    const hiddenList = page
      .getByTestId('screen-scroll')
      .filter({ has: page.getByTestId('member-entry') });
    await hiddenList.evaluate((element) => element.dispatchEvent(new Event('scroll')));
    await page.goBack();
    await expect(page.getByTestId('members-screen')).toBeVisible();
    // Shown as it was left, at once, with the entries around it: not drawn
    // again from the top. (The entry last pressed is kept drawn whatever
    // happens, so it alone proves nothing.)
    await expectDrawnAround(scroller, 'Member 200');
    await expect(page.getByRole('link', { name: /^Member 200\b/ })).toBeInViewport();
    expect(api.requestsTo('GET /v1/members')).toHaveLength(1);
    expect(
      await page.evaluate(() => (window as unknown as { notReloaded?: boolean }).notReloaded),
    ).toBe(true);

    // And through the link on the profile, the same.
    await press(page, page.getByRole('link', { name: /^Member 201\b/ }));
    await expect(page.getByRole('heading', { name: 'Member 201' })).toBeVisible();
    await hiddenList.evaluate((element) => element.dispatchEvent(new Event('scroll')));
    await press(page, link(page, t('member.memberProfile.list')));
    await expect(page.getByTestId('members-screen')).toBeVisible();
    await expectDrawnAround(scroller, 'Member 201');
    await expect(page.getByRole('link', { name: /^Member 201\b/ })).toBeInViewport();
    expect(api.requestsTo('GET /v1/members')).toHaveLength(1);
  });

  test('draws only what is near the display, however long it is', async ({ page }) => {
    await stubApi(page, { profilesOn: true, others: manyProfiles(500) });
    await page.goto('/members');
    await expect(page.getByTestId('members-count')).toBeVisible();
    const drawn = await page.getByTestId('member-entry').count();
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(100);
  });

  test('"Opening a shared profile link": shows the profile without loading the list, which loads once it is shown', async ({
    page,
  }) => {
    // Task 2.8 of add-member-profiles. The web server answers a profile's
    // address with the page of the `/members/[id]` route (`deploy/Caddyfile`);
    // `expo serve` does not, so the test answers it the same way.
    const api = await stubApi(page, on);
    const profilePage = path.resolve(__dirname, '../dist/members/[id].html');
    await page.route(
      (url) => url.pathname === '/members/p-3',
      (route) => route.fulfill({ path: profilePage, contentType: 'text/html' }),
    );
    await page.goto('/members/p-3');
    await expect(page.getByTestId('member-profile-screen')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Deepa Nair' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(api.requestsTo('GET /v1/members/{profileId}').map((request) => request.url())).toEqual([
      expect.stringMatching(/\/v1\/members\/p-3$/),
    ]);
    expect(api.requestsTo('GET /v1/members')).toHaveLength(0);

    // The list is loaded when it is shown, once, and kept while a profile is open.
    await press(page, link(page, t('member.memberProfile.list')));
    await expect(page.getByTestId('members-screen')).toBeVisible();
    await expect(page.getByTestId('members-count')).toBeVisible();
    await press(page, page.getByRole('link', { name: /^Bina Shah/ }));
    await expect(page.getByRole('heading', { name: 'Bina Shah' })).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('members-count')).toBeVisible();
    expect(api.requestsTo('GET /v1/members')).toHaveLength(1);
  });

  test('"A profile that no longer exists": one message, and the list offered', async ({ page }) => {
    const api = await stubApi(page, on);
    await page.goto('/members');
    await expect(page.getByTestId('members-count')).toBeVisible();
    api.removeProfile('p-2');
    await press(page, page.getByRole('link', { name: /^Chetan Iyer/ }));

    await expect(page.getByTestId('member-profile-not-available-screen')).toBeVisible();
    await press(page, link(page, t('member.memberProfile.list')));
    await expect(page.getByTestId('members-screen')).toBeVisible();
  });
});

test.describe('the members list with 500 members, at phone size with the processor slowed four times', () => {
  test('never freezes for more than 200 ms while it opens and is scrolled through', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'Measured at phone size, in Chromium.');
    await stubApi(page, { profilesOn: true, others: manyProfiles(500) });
    await page.addInitScript(() => {
      const record = window as unknown as { longTasks: number[] };
      record.longTasks = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) record.longTasks.push(entry.duration);
      }).observe({ type: 'longtask', buffered: true });
    });
    await page.goto('/');
    await expect(link(page, t('member.home.members'))).toBeVisible();

    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    // Only what the list does counts: start counting from here.
    await page.evaluate(() => {
      (window as unknown as { longTasks: number[] }).longTasks = [];
    });

    await press(page, link(page, t('member.home.members')));
    await expect(page.getByTestId('members-count')).toBeVisible();
    const scroller = page.getByTestId('members-screen').getByTestId('screen-scroll');
    // Through the whole list and back up, a display's height at a time.
    for (let pass = 0; pass < 2; pass += 1) {
      const end = await scroller.evaluate((element) => element.scrollHeight);
      for (let step = 0; step < 300; step += 1) {
        const done = await scroller.evaluate((element, down) => {
          element.scrollBy(0, down ? 700 : -700);
          return down
            ? element.scrollTop + element.clientHeight >= element.scrollHeight - 1
            : element.scrollTop === 0;
        }, pass === 0);
        await page.waitForTimeout(50);
        if (done) break;
      }
      expect(end).toBeGreaterThan(0);
    }
    await expect(page.getByRole('link', { name: /^Member 001\b/ })).toBeInViewport();
    await press(page, page.getByRole('link', { name: /^Member 001\b/ }));
    await expect(page.getByTestId('member-profile-screen')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('members-screen')).toBeVisible();
    await page.waitForTimeout(300);

    const longTasks = await page.evaluate(
      () => (window as unknown as { longTasks: number[] }).longTasks,
    );
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const longest = Math.max(0, ...longTasks);
    testInfo.annotations.push({
      type: 'longest freeze',
      description: `${Math.round(longest)} ms over ${longTasks.length} long tasks`,
    });
    console.log(
      `Members list, 500 members, CPU slowed 4x: longest freeze ${Math.round(longest)} ms; long tasks: ${longTasks.map((value) => Math.round(value)).join(', ') || 'none'}`,
    );
    expect(longest).toBeLessThanOrEqual(200);
  });
});

test.describe('what members write is shown only as text', () => {
  const written: StubProfile = {
    id: 'p-9',
    displayName: '<b>Esha</b> <img src=x onerror="alert(1)">',
    formerEmployer: 'javascript:alert(1)',
    role: 'https://example.com/me +91 98765 43210',
    yearLeft: 2020,
  };

  test('markup, a javascript: address, a web address and a phone number stay plain text, in the list and on the profile', async ({
    page,
  }) => {
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    await stubApi(page, { profilesOn: true, others: [written] });
    await page.goto('/members');
    const list = page.getByTestId('members-screen');
    await expect(list.getByText(written.displayName, { exact: true })).toBeVisible();
    await expect(list.getByText(written.formerEmployer!, { exact: true })).toBeVisible();

    await press(page, page.getByTestId('member-entry'));
    const profile = page.getByTestId('member-profile-screen');
    await expect(profile).toBeVisible();
    for (const text of [written.displayName, written.formerEmployer!, written.role!]) {
      await expect(profile.getByText(text, { exact: true })).toBeVisible();
    }
    // Nothing of it became an element, and the only links are the report and the way back.
    expect(await page.locator('#root b, #root img, #root script').count()).toBe(0);
    const links = await profile
      .locator('a')
      .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')));
    expect(links).toEqual([
      `mailto:help@example.com?body=${encodeURIComponent(`${new URL(page.url()).origin}/members/p-9`)}`,
      '/members',
    ]);
    expect(dialogs).toEqual([]);
  });

  test('"Reporting a profile": the message goes to the contact address and holds only the profile’s address', async ({
    page,
  }) => {
    await stubApi(page, on);
    await page.goto('/members');
    await press(page, page.getByRole('link', { name: /^Deepa Nair/ }));
    const report = link(page, t('member.memberProfile.report'));
    await expect(report).toBeVisible();
    const href = (await report.getAttribute('href'))!;
    const address = new URL(href);
    expect(address.protocol).toBe('mailto:');
    expect(address.pathname).toBe('help@example.com');
    expect([...address.searchParams.keys()]).toEqual(['body']);
    expect(address.searchParams.get('body')).toBe(`${new URL(page.url()).origin}/members/p-3`);
    // It opens the mail app, not a new tab.
    expect(await report.getAttribute('target')).toBeNull();
    // For a phone with no mail app, the contact address is there as text.
    const written = page.getByTestId('report-address');
    await expect(written).toHaveText(
      t('member.memberProfile.reportAddress', { contactAddress: 'help@example.com' }),
    );
    await expect(written).toBeVisible();
    expect(await written.locator('a').count()).toBe(0);
  });

  test('"What is shown before the box": the copy kept of a removed profile, and links to the terms and the privacy notice, before an agreement to both', async ({
    page,
  }) => {
    await openProfile(page);
    const removedKept = page.getByTestId('profile-removed-kept');
    await expect(removedKept).toHaveText(t('member.profile.agreement.removedKept', { days: 180 }));
    const rules = link(page, t('member.profile.agreement.rulesLink'));
    const notice = link(page, t('member.profile.agreement.noticeLink'));
    expect(await rules.getAttribute('href')).toBe(currentDocuments.terms.url);
    expect(await notice.getAttribute('href')).toBe(currentDocuments.privacyNotice.url);
    // The box's name is the agreement to both.
    await expect(agreementBox(page)).toBeVisible();
    // In this order on the page: what is kept, the two links, then the box.
    const top = async (locator: typeof rules) => (await locator.boundingBox())!.y;
    const order = [
      await top(removedKept),
      await top(rules),
      await top(notice),
      await top(agreementBox(page)),
    ];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
