import type { DocumentHistory, RenderedDocument } from '@app/i18n/documents';
import {
  documentHistory,
  documentPageMeta,
  documentVersions,
  renderPrivacyNotice,
  renderTerms,
  versionedDocuments,
} from '@app/i18n/documents';
import type { Fact, FactId } from '@app/i18n/facts';
import { deploymentFacts, factsToConfirm } from '@app/i18n/facts';
import { expect, test, type Page } from '@playwright/test';

import type { PresentedDocument } from '../src/documents';
import {
  changeLogEntries,
  DocumentsBuildError,
  documentsMode,
  presentDocuments,
  versionLines,
} from '../src/documents';
import { t } from '../src/wording';
import { landingPath, privacyNoticePath, termsPath } from './support/pages';

// Spec: legal-documents, "Both documents are published and readable on a
// phone", "The documents stay out of search engines during the pilot" and
// "Each document has one version, shown and recorded alike".
//
// The build these tests run against is given no settings, as every build
// but a deployment's is: it shows both documents as drafts, with
// placeholders for the details of the person responsible.

/** The documents as the build under test renders them: no settings at all. */
const documents = [
  { name: 'terms', path: termsPath, rendered: renderTerms({ settings: {} }) },
  {
    name: 'privacy notice',
    path: privacyNoticePath,
    rendered: renderPrivacyNotice({ settings: {} }),
  },
] as const;

/** Every piece of text a document's blocks hold, as a person reads it. */
function textsOf(document: RenderedDocument): string[] {
  return document.sections.flatMap((section) => [
    section.heading,
    ...section.blocks.flatMap((block) => {
      switch (block.kind) {
        case 'paragraph':
        case 'subheading':
          return [block.text];
        case 'list':
          return block.items.map((item) =>
            item.term === undefined ? item.text : `${item.term}: ${item.text}`,
          );
        case 'quotation':
          return [...(block.heading === undefined ? [] : [block.heading]), ...block.paragraphs];
      }
    }),
  ]);
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The page's headings, in order, as level and text. */
async function headings(page: Page) {
  return page
    .locator('main')
    .locator('h1, h2, h3, h4, h5, h6')
    .evaluateAll((elements) =>
      elements.map((element) => ({
        level: Number(element.tagName.slice(1)),
        text: (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
        id: element.id,
      })),
    );
}

const sizes = [
  { size: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  {
    size: 'phone',
    use: { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true },
  },
] as const;

for (const { size, use } of sizes) {
  test.describe(`at ${size} size`, () => {
    test.use(use);

    for (const { name, path, rendered } of documents) {
      test.describe(`the ${name}`, () => {
        test('shows every section, under its own heading, in the order it is written', async ({
          page,
        }) => {
          const response = await page.goto(path);
          expect(response?.status()).toBe(200);
          await expect(page).toHaveTitle(rendered.title);
          await expect(page.getByRole('heading', { level: 1 })).toHaveText(rendered.title);

          // Each section's heading, as a heading, in the order of the document.
          const found = await headings(page);
          const sectionIds: string[] = rendered.sections.map((section) => section.id);
          expect(found.filter(({ id }) => sectionIds.includes(id)).map(({ id }) => id)).toEqual(
            sectionIds,
          );
          for (const section of rendered.sections) {
            await expect(page.locator(`[id="${section.id}"]`)).toHaveText(section.heading);
            await expect(page.locator(`[id="${section.id}"]`)).toBeVisible();
          }

          // Everything the document says is on the page.
          const shown = squash(await page.locator('main').innerText());
          for (const text of textsOf(rendered)) expect(shown).toContain(squash(text));
        });

        test('has headings in order, one level at a time, and a list of sections that links to each', async ({
          page,
        }) => {
          await page.goto(path);

          const found = await headings(page);
          expect(found[0]?.level).toBe(1);
          expect(found.filter(({ level }) => level === 1)).toHaveLength(1);
          found.forEach(({ level }, index) => {
            if (index > 0) expect(level - (found[index - 1]?.level ?? 0)).toBeLessThanOrEqual(1);
          });

          const contents = page.getByRole('navigation', { name: t('site.document.contents') });
          await expect(contents).toBeVisible();
          for (const section of rendered.sections) {
            const link = contents.getByRole('link', { name: section.heading, exact: true });
            await expect(link).toHaveAttribute('href', `#${section.id}`);
          }
          // Following one takes the reader to that section.
          const last = rendered.sections.at(-1);
          if (last === undefined) throw new Error('the document has no section');
          await contents.getByRole('link', { name: last.heading, exact: true }).click();
          await expect(page).toHaveURL(new RegExp(`#${last.id}$`));
          await expect(page.locator(`[id="${last.id}"]`)).toBeInViewport();
        });

        test('says it is a draft and not the published document, and presents no version', async ({
          page,
        }) => {
          await page.goto(path);

          const statement = page.getByTestId('draft-statement');
          await expect(statement).toBeVisible();
          await expect(statement).toContainText(t('site.document.draft.title'));
          await expect(statement).toContainText(t('site.document.draft.body'));
          // Before anything else is read.
          const above = await statement.evaluate(
            (element) =>
              element.getBoundingClientRect().bottom <=
              (document.querySelector('h1')?.getBoundingClientRect().top ?? 0),
          );
          expect(above).toBe(true);

          await expect(page.getByTestId('document-version')).toHaveCount(0);
          const shown = await page.locator('main').innerText();
          for (const change of rendered.changeLog) expect(shown).not.toContain(change.version);
          expect(shown).not.toMatch(/in force since/i);
          await expect(
            page.getByRole('heading', { name: t('site.document.changeLog.heading') }),
          ).toBeVisible();
        });

        // Task 6.1: which document and which version of its text the page
        // was built from, for the deployment's build and the one-origin
        // journey to compare with what the API serves. Not shown: a draft
        // still presents no version (the test above).
        test('says, in two meta elements no reader is shown, which document it is and the version of its text', async ({
          page,
        }) => {
          await page.goto(path);
          const meta = (name: string) => page.locator(`head meta[name="${name}"]`);
          await expect(meta(documentPageMeta.document)).toHaveCount(1);
          await expect(meta(documentPageMeta.document)).toHaveAttribute('content', rendered.id);
          await expect(meta(documentPageMeta.version)).toHaveCount(1);
          await expect(meta(documentPageMeta.version)).toHaveAttribute(
            'content',
            documentVersions()[rendered.id],
          );
          expect(rendered.version.label).toBe(documentVersions()[rendered.id]);
        });

        test('shows a placeholder as words in square brackets, set apart but still text', async ({
          page,
        }) => {
          await page.goto(path);

          const placeholder = page.locator('.pending', { hasText: '[full name]' }).first();
          await expect(placeholder).toBeVisible();
          // It is read with the sentence it is in: nothing hides it from a screen reader.
          await expect(placeholder).not.toHaveAttribute('aria-hidden', /.*/);
          const paragraph = page.locator('main p', { has: placeholder }).first();
          await expect(paragraph).toContainText('[full name]');
          // Set apart: a background of its own.
          const backgrounds = await placeholder.evaluate((element) => ({
            own: getComputedStyle(element).backgroundColor,
            page: getComputedStyle(document.body).backgroundColor,
          }));
          expect(backgrounds.own).not.toBe(backgrounds.page);
        });

        test('keeps every list number and bullet inside the margin of the page', async ({
          page,
        }) => {
          await page.goto(path);
          // A list's marker is drawn to the left of its item, in the item's
          // padding; a number of two digits is wider than one. Each marker
          // is measured in the item's own font and must start no further
          // left than the column's text, which on a phone is the 16 pixel
          // margin of the screen.
          const outside = await page.evaluate(() => {
            const main = document.querySelector('main');
            if (!main) return ['there is no main'];
            const column =
              main.getBoundingClientRect().left +
              Number.parseFloat(getComputedStyle(main).paddingLeft);
            const canvas = document.createElement('canvas').getContext('2d');
            if (!canvas) return ['no canvas'];
            const problems: string[] = [];
            for (const item of main.querySelectorAll('li')) {
              const list = item.parentElement;
              if (!list) continue;
              const style = getComputedStyle(item);
              if (style.listStyleType === 'none' || style.listStylePosition !== 'outside') continue;
              const ordinal =
                [...list.children].indexOf(item) +
                (list instanceof HTMLOListElement ? list.start : 1);
              const marker = list.tagName === 'OL' ? `${String(ordinal)}. ` : '\u2022 ';
              canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
              const left =
                item.getBoundingClientRect().left +
                Number.parseFloat(style.paddingLeft) -
                canvas.measureText(marker).width;
              // A pixel either way for how the browser rounds a marker's width.
              if (left < column - 1.5) {
                problems.push(
                  `${marker.trim()} ${(item.textContent ?? '').trim().slice(0, 30)}: starts ${String(Math.round(column - left))} pixels left of the margin`,
                );
              }
            }
            return problems;
          });
          expect(outside).toEqual([]);
        });

        test('fits the width of the screen, at 100 and at 200 percent text size', async ({
          page,
        }) => {
          await page.goto(path);
          const fits = () =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
            );
          expect(await fits()).toBe(true);

          const text = page.locator('main :is(h1, h2, h3, h4, p, li, strong, span, a)');
          const before = await text.evaluateAll((elements) =>
            elements.map((element) => Number.parseFloat(getComputedStyle(element).fontSize)),
          );
          await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
          const after = await text.evaluateAll((elements) =>
            elements.map((element) => Number.parseFloat(getComputedStyle(element).fontSize)),
          );
          expect(before.length).toBeGreaterThan(20);
          after.forEach((value, index) => expect(value).toBeCloseTo((before[index] ?? 0) * 2, 1));
          expect(await fits()).toBe(true);

          // Nothing runs off the side or is cut off.
          const width = page.viewportSize()?.width ?? 0;
          const outside = await text.evaluateAll(
            (elements, right) =>
              elements
                .map((element) => ({ element, box: element.getBoundingClientRect() }))
                .filter(
                  ({ element, box }) =>
                    box.width > 0 &&
                    (box.left < 0 ||
                      box.right > right + 0.5 ||
                      (element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1)),
                )
                .map(({ element }) => (element.textContent ?? '').slice(0, 40)),
            width,
          );
          expect(outside).toEqual([]);
        });

        test('links home, and the link works with the keyboard alone', async ({ page }) => {
          await page.goto(path);

          const home = page.getByRole('link', { name: t('site.document.homeLink'), exact: true });
          await home.focus();
          await expect(home).toBeFocused();
          await page.keyboard.press('Enter');
          await expect(page).toHaveURL(landingPath);
        });
      });
    }

    test('the privacy notice shows its summary and its full list apart from the main part', async ({
      page,
    }) => {
      const notice = renderPrivacyNotice({ settings: {} });
      await page.goto(privacyNoticePath);

      // "In short" comes first, in a box of its own.
      const summary = page.locator('.summary');
      await expect(summary).toHaveCount(1);
      const summarySections = notice.sections.filter((section) => section.part === 'summary');
      expect(summarySections.length).toBeGreaterThan(0);
      for (const section of summarySections) {
        await expect(summary.locator(`[id="${section.id}"]`)).toHaveText(section.heading);
      }
      const border = await summary.evaluate((element) => getComputedStyle(element).borderTopStyle);
      expect(border).toBe('solid');
      const found = await headings(page);
      // It is the first section of the page.
      const sectionIds: string[] = notice.sections.map((section) => section.id);
      expect(found.find(({ id }) => sectionIds.includes(id))?.id).toBe(summarySections[0]?.id);

      // "The full list": a heading of its own, with its sections one level below it.
      const fullList = notice.partHeadings.fullList;
      if (fullList === undefined) throw new Error('the notice has no full list');
      const index = found.findIndex(({ text }) => text === fullList);
      expect(found[index]?.level).toBe(2);
      const fullListSections = notice.sections.filter((section) => section.part === 'fullList');
      for (const section of fullListSections) {
        expect(found.find(({ id }) => id === section.id)?.level).toBe(3);
      }
      // And every section of the main part comes before it, at level 2.
      for (const section of notice.sections.filter(({ part }) => part === 'main')) {
        const at = found.findIndex(({ id }) => id === section.id);
        expect(at).toBeLessThan(index);
        expect(found[at]?.level).toBe(2);
      }
    });
  });
}

test('the landing page links to both documents, which open from it', async ({ page }) => {
  for (const [label, path, title] of [
    [t('site.landing.documents.terms'), termsPath, renderTerms().title],
    [t('site.landing.documents.privacyNotice'), privacyNoticePath, renderPrivacyNotice().title],
  ] as const) {
    await page.goto(landingPath);
    const link = page.getByRole('link', { name: label, exact: true });
    await expect(link).toHaveAttribute('href', path);
    await link.click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  }
});

test.describe('how a build presents the documents', () => {
  /** Made-up details, as a deployment's settings would give real ones. */
  const details = {
    PRODUCT_NAME: 'Example Name',
    RESPONSIBLE_PERSON_NAME: "Rhea D'Souza",
    RESPONSIBLE_PERSON_CITY: 'Example City',
    CONTACT_EMAIL: 'help@example.com',
    CONTACT_REPLY_DAYS: '2',
  };

  /** A made-up value of each kind, for a fact nobody knows yet. */
  const madeUpValue: Record<Fact['kind'], unknown> = {
    period: { amount: 7, unit: 'days' },
    company: 'Example Mail Company',
    country: 'IN',
    place: { city: null, country: 'IN' },
    flag: true,
    useOfData: { handlesItToDoOurWork: true, keepsAndUsesItsOwnUsageRecords: true },
    subProcessors: { count: 1, countries: ['IN'] },
  };

  /**
   * A fixture of facts with every fact confirmed, and a made-up value for
   * each nobody knows yet, made from the real file
   * for these tests alone: the real file still has facts to confirm.
   */
  const allConfirmed = Object.fromEntries(
    Object.entries(deploymentFacts).map(([id, fact]) => {
      const { toConfirm: _confirmed, ...rest } = fact as Fact & { toConfirm?: unknown };
      // Where a place is not known yet, the country the facts already name
      // for the email company's data, which the notice says it must match.
      const value =
        rest.kind === 'place'
          ? deploymentFacts['emailCompany.dataLocation'].value
          : madeUpValue[rest.kind];
      return [id, rest.value === null ? { ...rest, value } : rest];
    }),
  ) as unknown as typeof deploymentFacts;
  /** The fact this privacy notice rests on that a test leaves unconfirmed. */
  const unconfirmedId = factsToConfirm(renderPrivacyNotice().factIds)[0]?.fact as FactId;

  /** Each of the three at one approved version, for these tests alone. */
  const approvedHistory = Object.fromEntries(
    versionedDocuments.map((document) => {
      const [first] = documentHistory[document];
      return [
        document,
        [
          {
            ...first,
            version: '2026-12-05',
            effectiveDate: '2026-12-05',
            fingerprint: 'a'.repeat(64),
            kind: 'first',
          },
        ],
      ];
    }),
  ) as unknown as DocumentHistory;

  test('shows drafts in every build that is not told to publish', () => {
    for (const settings of [{}, { SITE_DOCUMENTS: '' }, { SITE_DOCUMENTS: 'draft' }, details]) {
      const presented = presentDocuments(settings, '2026-12-01');
      expect(presented.mode).toBe('draft');
      expect(presented.terms.standing).toBe('draft');
      expect(presented.privacyNotice.standing).toBe('draft');
      expect(versionLines(presented.terms)).toEqual([]);
    }
    // With the details it was given, and placeholders for the rest.
    const given = presentDocuments(details, '2026-12-01');
    expect(given.terms.document.placeholders).toEqual([]);
    expect(presentDocuments({}, '2026-12-01').terms.document.placeholders.length).toBe(4);
  });

  test("a deployment's build shows drafts, with the real details, while any version is a draft", () => {
    // Today every version is a draft and facts are still to confirm.
    const presented = presentDocuments({ ...details, SITE_DOCUMENTS: 'deployment' }, '2026-12-01');
    expect(presented.mode).toBe('deployment');
    expect(presented.published).toBe(false);
    for (const each of [presented.terms, presented.privacyNotice]) {
      expect(each.standing).toBe('draft');
      expect(versionLines(each)).toEqual([]);
      expect(each.document.placeholders).toEqual([]);
    }
    expect(presented.privacyNotice.document.unconfirmedFacts.length).toBeGreaterThan(0);

    // One approved version beside a draft: both are still shown as drafts.
    const mixed = presentDocuments({ ...details, SITE_DOCUMENTS: 'deployment' }, '2026-12-20', {
      facts: allConfirmed,
      history: { ...approvedHistory, ageDeclaration: documentHistory.ageDeclaration },
    });
    expect(mixed.published).toBe(false);
    expect(mixed.terms.standing).toBe('draft');
    expect(mixed.privacyNotice.standing).toBe('draft');
  });

  test("a deployment's build stops while a detail is missing or not accepted, drafts or not, naming no value", () => {
    const attempt = (settings: Record<string, string>) => () =>
      presentDocuments({ ...settings, SITE_DOCUMENTS: 'deployment' }, '2026-12-01');
    expect(attempt({})).toThrow(DocumentsBuildError);
    expect(attempt({})).toThrow(
      /^The terms and the privacy notice cannot be shown by this build, even as drafts:/,
    );
    expect(attempt({})).toThrow(/RESPONSIBLE_PERSON_NAME is not set/);
    const { CONTACT_EMAIL: _left, ...withoutAddress } = details;
    expect(attempt(withoutAddress)).toThrow(/CONTACT_EMAIL is not set/);
    expect(attempt({ ...details, RESPONSIBLE_PERSON_CITY: 'City <b>' })).toThrow(
      /RESPONSIBLE_PERSON_CITY is not set, or is not a value a build accepts/,
    );
    expect(attempt({ ...details, CONTACT_REPLY_DAYS: '22' })).toThrow(
      /CONTACT_REPLY_DAYS promises a reply later than the full answer to a complaint/,
    );
    let message = '';
    try {
      attempt({ ...details, CONTACT_REPLY_DAYS: '22' })();
    } catch (error) {
      message = (error as Error).message;
    }
    // A draft is not refused for its facts or its versions.
    expect(message).not.toContain('nobody has confirmed yet');
    expect(message).not.toContain('at a draft version');
    for (const value of ["Rhea D'Souza", 'Example City', 'help@example.com', 'Example Name']) {
      expect(message).not.toContain(value);
    }
  });

  test("a deployment's build with no draft version stops while a fact is unconfirmed, naming the fact and no value", () => {
    const oneUnconfirmed = {
      ...allConfirmed,
      [unconfirmedId]: deploymentFacts[unconfirmedId],
    };
    let message = '';
    try {
      presentDocuments({ ...details, SITE_DOCUMENTS: 'deployment' }, '2026-12-20', {
        facts: oneUnconfirmed,
        history: approvedHistory,
      });
    } catch (error) {
      expect(error).toBeInstanceOf(DocumentsBuildError);
      message = (error as Error).message;
    }
    expect(message).toMatch(/^The terms and the privacy notice cannot be published by this build:/);
    expect(message).toContain(`1 fact nobody has confirmed yet: ${unconfirmedId}.`);
    expect(message).not.toContain('at a draft version');
    for (const value of ["Rhea D'Souza", 'Example City', 'help@example.com', 'Example Name']) {
      expect(message).not.toContain(value);
    }
  });

  test("a deployment's build with no draft version and every fact confirmed publishes both, with the version shown", () => {
    const presented = presentDocuments({ ...details, SITE_DOCUMENTS: 'deployment' }, '2026-12-20', {
      facts: allConfirmed,
      history: approvedHistory,
    });
    expect(presented.published).toBe(true);
    for (const each of [presented.terms, presented.privacyNotice]) {
      expect(each.standing).toBe('inForce');
      expect(each.document.version.isDraft).toBe(false);
      expect(versionLines(each)).toEqual([
        t('site.document.version.inForce', { version: '2026-12-05', date: '5 December 2026' }),
      ]);
      expect(each.document.unconfirmedFacts).toEqual([]);
    }
  });

  test('refuses a setting that is neither, so that a typing mistake is not taken for either', () => {
    for (const value of ['publish', 'published', 'Deployment', 'production', 'true']) {
      expect(() => documentsMode({ SITE_DOCUMENTS: value })).toThrow(
        'SITE_DOCUMENTS must be "deployment", "draft" or not set. The documents were not built.',
      );
    }
  });

  /** A rendered document at an approved version, which no document has yet. */
  function approved(
    standing: PresentedDocument['standing'],
    previous: { label: string; effectiveDate: `${number}-${number}-${number}` } | null,
  ): PresentedDocument {
    const document = renderTerms({ settings: details });
    return {
      standing,
      document: {
        ...document,
        version: {
          ...document.version,
          label: '2027-01-05',
          isDraft: false,
          publishedDate: '2027-01-05',
          effectiveDate: '2027-01-19',
          takesEffectLater: true,
          previous,
        },
        changeLog: [
          {
            version: '2027-01-05',
            isDraft: false,
            effectiveDate: '2027-01-19',
            kind: 'change',
            whatChanged: 'Something changed.',
            agreedWordingChanged: true,
            freshAgreementNeeded: false,
          },
          {
            version: '2026-12-10',
            isDraft: false,
            effectiveDate: '2026-12-10',
            kind: 'first',
            whatChanged: 'The first version.',
            agreedWordingChanged: false,
            freshAgreementNeeded: false,
          },
        ],
      },
    };
  }

  test('says of a published version when it took effect, or when it takes effect and what applies until then', () => {
    const previous = { label: '2026-12-10', effectiveDate: '2026-12-10' } as const;
    expect(versionLines(approved('inForce', previous))).toEqual([
      'Version 2027-01-05, in force since 19 January 2027.',
    ]);
    expect(versionLines(approved('notYetInForce', previous))).toEqual([
      'Version 2027-01-05, published on 5 January 2027. It takes effect on 19 January 2027.',
      'Until then, version 2026-12-10 applies to members who joined before 5 January 2027. Anyone who joins from 5 January 2027 agrees to this version.',
    ]);
    expect(versionLines(approved('draft', previous))).toEqual([]);

    expect(changeLogEntries(approved('inForce', previous))).toEqual([
      {
        version: 'Version 2027-01-05, from 19 January 2027',
        text: `Something changed. ${t('site.document.changeLog.agreedWording')}`,
      },
      { version: 'Version 2026-12-10, from 10 December 2026', text: 'The first version.' },
    ]);
    // A draft names no version in its list either.
    expect(changeLogEntries(approved('draft', previous))).toEqual([
      {
        version: t('site.document.changeLog.draft'),
        text: `Something changed. ${t('site.document.changeLog.agreedWording')}`,
      },
    ]);
  });
});
