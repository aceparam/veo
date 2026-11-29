import { describe, expect, it } from 'vitest';

import type { Catalogues, MessageKey } from '../src/index.ts';
import { catalogues, createTranslator, en, fallbackLocale, resolveLocale } from '../src/index.ts';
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
});
