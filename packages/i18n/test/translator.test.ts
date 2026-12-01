import { describe, expect, it } from 'vitest';

import type { Catalogues, MessageKey } from '../src/index.ts';
import {
  catalogues,
  createTranslator,
  en,
  fallbackLocale,
  isCatalogueProductName,
  PRODUCT_NAME_MAX_LENGTH,
  PRODUCT_NAME_RULE,
  PRODUCT_NAME_SETTING,
  productNameProblem,
  resolveLocale,
} from '../src/index.ts';
import { messagePlaceholders, placeholdersIn, sampleValues } from './placeholders.ts';

/** English plus a Hindi catalogue that covers only part of the keys. */
const withPartialHindi = {
  en,
  hi: {
    'member.cannotConnect.retry': 'फिर से कोशिश करें',
    'member.cannotConnect.body': '{productName} से संपर्क नहीं हो सका।',
  },
} as const satisfies Catalogues;

describe('createTranslator', () => {
  it('returns the wording for a key that is present', () => {
    const { t } = createTranslator('en');
    expect(t('member.cannotConnect.retry')).toBe('Try again');
    expect(t('site.notFound.heading')).toBe('Page not found');
  });

  it('uses the requested locale where it has the message', () => {
    const { locale, t } = createTranslator('hi', withPartialHindi);
    expect(locale).toBe('hi');
    expect(t('member.cannotConnect.retry')).toBe('फिर से कोशिश करें');
  });

  it('falls back to English for a message the locale is missing', () => {
    const { t } = createTranslator('hi', withPartialHindi);
    expect(t('member.cannotConnect.title')).toBe('Cannot connect');
    expect(t('member.loading.label')).toBe(en['member.loading.label']);
  });

  it('uses English throughout for an unsupported locale', () => {
    const { locale, t } = createTranslator('ta-IN', withPartialHindi);
    expect(locale).toBe('en');
    expect(t('member.cannotConnect.retry')).toBe('Try again');

    const shipped = createTranslator('fr');
    expect(shipped.locale).toBe('en');
    expect(shipped.t('member.cannotConnect.title')).toBe('Cannot connect');
  });

  it('uses English when no locale is given at all', () => {
    for (const nothing of [undefined, null, '', []] as const) {
      expect(createTranslator(nothing).locale).toBe('en');
    }
    expect(createTranslator().t('member.cannotConnect.retry')).toBe('Try again');
  });

  it('fills the product name into messages in any locale', () => {
    const name = en['product.name'];
    expect(createTranslator('en').t('member.home.title')).toBe(name);
    expect(createTranslator('hi', withPartialHindi).t('member.cannotConnect.body')).toBe(
      `${name} से संपर्क नहीं हो सका।`,
    );
  });

  it('fills values the caller supplies and leaves unknown placeholders visible', () => {
    const custom = {
      en: { ...en, 'member.home.body': 'Hello {firstName}, you have {count} of {total}.' },
    } as const satisfies Catalogues;
    const { t } = createTranslator('en', custom);
    expect(t('member.home.body', { firstName: 'Asha', count: 2 })).toBe(
      'Hello Asha, you have 2 of {total}.',
    );
    expect(t('member.home.title', { productName: 'Other' })).toBe('Other');
  });
});

// A deployment runs under a name of its own, which is written nowhere in the
// repository: the build is given it as a setting, and each surface creates
// its lookup with it. Everything else uses the catalogue's entry.
describe('a product name supplied by the build', () => {
  // Made up, and nothing like the catalogue's own name.
  const SUPPLIED = 'Example Name';
  const supplied = createTranslator('en', undefined, { productName: SUPPLIED });

  it('is not the name in the catalogue, or this group would prove nothing', () => {
    expect(SUPPLIED).not.toBe(en['product.name']);
    expect(SUPPLIED.toLowerCase()).not.toContain(en['product.name'].toLowerCase());
  });

  it('is the product name itself, and fills every message that names the product', () => {
    expect(supplied.t('product.name')).toBe(SUPPLIED);
    expect(supplied.t('member.home.title')).toBe(SUPPLIED);
    expect(supplied.t('member.signIn.title')).toBe(`Sign in to ${SUPPLIED}`);
    expect(supplied.t('site.landing.heading')).toBe(SUPPLIED);
    expect(supplied.t('email.signIn.code', { code: '012345' })).toBe(
      `Your code for signing in to ${SUPPLIED} is 012345`,
    );
  });

  it('leaves the catalogue\u2019s own name in no message at all', () => {
    const name = en['product.name'].toLowerCase();
    for (const key of Object.keys(en) as MessageKey[]) {
      const message = supplied.t(key, sampleValues);
      expect(message.toLowerCase(), key).not.toContain(name);
      // And every message that names the product in the catalogue names the supplied one.
      if (en[key].includes('{productName}')) expect(message, key).toContain(SUPPLIED);
    }
  });

  it('is used in every locale, whatever catalogue the wording comes from', () => {
    const hindi = createTranslator('hi', withPartialHindi, { productName: SUPPLIED });
    expect(hindi.t('member.cannotConnect.body')).toBe(
      `${SUPPLIED} \u0938\u0947 \u0938\u0902\u092a\u0930\u094d\u0915 \u0928\u0939\u0940\u0902 \u0939\u094b \u0938\u0915\u093e\u0964`,
    );
    expect(hindi.t('product.name')).toBe(SUPPLIED);
  });

  it('is the catalogue\u2019s entry when the build supplied nothing, or only spaces', () => {
    for (const nothing of [undefined, null, '', '   '] as const) {
      const { t } = createTranslator('en', undefined, { productName: nothing });
      expect(t('product.name')).toBe(en['product.name']);
      expect(t('member.home.title')).toBe(en['product.name']);
    }
    expect(createTranslator('en', undefined, {}).t('product.name')).toBe(en['product.name']);
    expect(createTranslator('en').t('product.name')).toBe(en['product.name']);
  });

  it('is used without the spaces around it', () => {
    const { t } = createTranslator('en', undefined, { productName: `  ${SUPPLIED} ` });
    expect(t('product.name')).toBe(SUPPLIED);
  });

  it('still gives way to a value the caller of the lookup supplies', () => {
    expect(supplied.t('member.home.title', { productName: 'Other' })).toBe('Other');
  });

  it('does not change the catalogue', () => {
    expect(en['product.name']).not.toBe(SUPPLIED);
    expect(createTranslator('en').t('member.home.title')).toBe(en['product.name']);
  });
});

describe('what a supplied product name may be', () => {
  it('is read from the setting PRODUCT_NAME', () => {
    expect(PRODUCT_NAME_SETTING).toBe('PRODUCT_NAME');
  });

  it.each([
    'Example',
    'Example Name',
    'EXAMPLE',
    'Example 2',
    'A',
    '7',
    'One Two Three',
    'Example-Name',
    'One-Two Three',
    'A-1 B-2',
  ])(
    'accepts words of letters and digits joined by single spaces or single hyphens: %j',
    (name) => {
      expect(productNameProblem(name)).toBeNull();
    },
  );

  it.each([
    ['nothing', ''],
    ['only a space', ' '],
    ['a space in front', ' Example'],
    ['a space at the end', 'Example '],
    ['two spaces together', 'Example  Name'],
    ['two hyphens together', 'Example--Name'],
    ['a hyphen in front', '-Example'],
    ['a hyphen at the end', 'Example-'],
    ['a space beside a hyphen', 'Example - Name'],
    ['a comma', 'Example, Name'],
    ['a full stop', 'Example.com'],
    ['an apostrophe', "Example's"],
    ['an underscore', 'Example_Name'],
    ['an ampersand', 'Example & Name'],
    ['a quotation mark', 'Example "Name"'],
    ['an angle bracket', 'Example <x@example.com>'],
    ['a line break', 'Example\nName'],
    ['a tab', 'Example\tName'],
    ['a dollar sign', 'Example$Name'],
    ['a hash sign', 'Example #1'],
    ['an accented letter', 'Ex\u00e4mple'],
    ['letters of another script', '\u0909\u0926\u093e\u0939\u0930\u0923'],
    ['a no-break space', 'Example\u00a0Name'],
  ])('refuses %s', (_what, name) => {
    expect(productNameProblem(name)).toBe('characters');
  });

  it(`refuses a name longer than ${PRODUCT_NAME_MAX_LENGTH} characters, and accepts one of exactly that length`, () => {
    expect(PRODUCT_NAME_MAX_LENGTH).toBe(30);
    expect(productNameProblem('A'.repeat(30))).toBeNull();
    expect(productNameProblem('Abcde '.repeat(4) + 'Abcdef')).toBeNull();
    expect(productNameProblem('A'.repeat(31))).toBe('too_long');
    expect(productNameProblem('Abcde '.repeat(5) + 'A')).toBe('too_long');
  });

  it('says the rule in one sentence, with the length', () => {
    expect(PRODUCT_NAME_RULE).toContain('single spaces or single hyphens');
    expect(PRODUCT_NAME_RULE).toContain(`${PRODUCT_NAME_MAX_LENGTH} characters`);
  });

  it('allows the catalogue\u2019s own name by its form, since it is what every other build shows', () => {
    expect(productNameProblem(en['product.name'])).toBeNull();
  });

  it('knows the catalogue\u2019s own name in any letter case, alone or as one of the words', () => {
    const name = en['product.name'];
    for (const same of [
      name,
      name.toLowerCase(),
      name.toUpperCase(),
      ` ${name} `,
      `${name} Club`,
      `The ${name.toLowerCase()} Club`,
      `Club-${name.toUpperCase()}`,
    ]) {
      expect(isCatalogueProductName(same), same).toBe(true);
    }
    for (const other of ['Example', 'Example Name', `${name}x`, `x${name}`, `${name}2 Club`, '']) {
      expect(isCatalogueProductName(other), other).toBe(false);
    }
  });
});

describe('resolveLocale', () => {
  it('matches a regional tag to its language', () => {
    expect(resolveLocale('en-IN')).toBe('en');
    expect(resolveLocale('hi-IN', withPartialHindi)).toBe('hi');
    expect(resolveLocale('HI_in', withPartialHindi)).toBe('hi');
  });

  it('takes the first supported entry of a preference list', () => {
    expect(resolveLocale(['ta-IN', 'hi-IN', 'en-IN'], withPartialHindi)).toBe('hi');
    expect(resolveLocale(['ta-IN', 'bn'], withPartialHindi)).toBe('en');
  });

  it('does not treat an inherited property name as a locale', () => {
    expect(resolveLocale('constructor', withPartialHindi)).toBe('en');
    expect(resolveLocale('toString', withPartialHindi)).toBe('en');
  });
});

describe('English catalogue', () => {
  const keys = Object.keys(en) as MessageKey[];
  const { t } = createTranslator('en');

  it('is the fallback locale and ships complete', () => {
    expect(fallbackLocale).toBe('en');
    expect(catalogues.en).toBe(en);
  });

  it('has wording for every key, with every placeholder filled', () => {
    for (const key of keys) {
      const message = t(key, sampleValues);
      expect(message.trim(), key).not.toBe('');
      expect(message, key).not.toMatch(/[{}]/);
    }
  });

  it('asks whoever shows a message for exactly the values listed for it', () => {
    for (const key of keys) {
      expect(placeholdersIn(en[key]), key).toEqual(messagePlaceholders[key] ?? []);
    }
    for (const names of Object.values(messagePlaceholders)) {
      for (const name of names) expect(sampleValues).toHaveProperty(name);
    }
  });

  it('writes the product name in exactly one entry', () => {
    const name = en['product.name'];
    expect(name.trim()).not.toBe('');
    const entriesNamingIt = keys.filter((key) => en[key].includes(name));
    expect(entriesNamingIt).toEqual(['product.name']);
  });

  it.each([
    'member.home.title',
    'member.home.body',
    'member.loading.label',
    'member.cannotConnect.title',
    'member.cannotConnect.body',
    'member.cannotConnect.retry',
    'member.updateRequired.title',
    'member.updateRequired.body',
    'member.updateRequired.action.android',
    'member.updateRequired.action.ios',
    'site.landing.title',
    'site.landing.metaDescription',
    'site.landing.heading',
    'site.landing.description',
    'site.landing.audience',
    'site.landing.status',
    'site.notFound.title',
    'site.notFound.heading',
    'site.notFound.body',
    'site.notFound.homeLink',
  ] satisfies MessageKey[])('covers %s', (key) => {
    expect(keys).toContain(key);
  });

  it('shows the product name on the home screen and the landing page', () => {
    const name = en['product.name'];
    expect(t('member.home.title')).toContain(name);
    expect(t('site.landing.heading')).toContain(name);
    expect(t('site.landing.description')).toContain(name);
  });

  it('does not call the product verified on the landing page: nobody is checked in the pilot', () => {
    // The terms say that members are not checked. A page that said
    // "verified" beside them would claim what is not done.
    for (const key of keys.filter((entry) => entry.startsWith('site.landing.'))) {
      expect(en[key].toLowerCase(), key).not.toMatch(/verif/);
    }
    // Nothing can be posted yet, so it "is being built"; and what is exited
    // is said, because "voluntary exit" alone can be misread.
    expect(t('site.landing.description')).toBe(
      `${en['product.name']} is being built as a community for people who took early retirement or a voluntary exit from an employer, starting in India.`,
    );
    expect(en['site.landing.metaDescription']).toBe(en['site.landing.description']);
    expect(en['site.landing.description']).not.toMatch(/ is a community\b/);
  });
});
