import { profileInputSchema } from '@app/contract';

import type * as Counting from '../forms/countGraphemes';

// Task 1.3 of add-member-profiles: on Android and iOS the profile text rules
// count characters with a polyfill of `Intl.Segmenter`, which Hermes lacks.
// These tests run as the Android and the iOS app, so they load
// `countGraphemes.ts`, the native file. Jest runs on Node, which has its own
// `Intl.Segmenter`; it is taken away here, as on Hermes, before the file is
// loaded. Nobody has run this on a phone.

const ZWJ = '‍';
const ZWNJ = '‌';
/** 60 characters as people see them, with both joiners, each ending its cluster before a space. */
const devanagariName = `क्${ZWJ} ${'कि'.repeat(28)} क्${ZWNJ} ${'कि'.repeat(27)}`;

/** `Intl` as Hermes has it: `Segmenter` may be missing. */
type IntlWithSegmenter = Omit<typeof Intl, 'Segmenter'> & { Segmenter?: typeof Intl.Segmenter };

describe('counting characters on Android and iOS', () => {
  const intl = Intl as IntlWithSegmenter;
  const nodesOwn = intl.Segmenter;

  afterEach(() => {
    intl.Segmenter = nodesOwn;
  });

  it('works where the engine has no Intl.Segmenter, as on Hermes, by loading the polyfill', () => {
    delete intl.Segmenter;
    jest.isolateModules(() => {
      // Loaded now, with Intl.Segmenter gone, as the app loads it on a phone.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { countGraphemes } = require('../forms/countGraphemes') as typeof Counting;
      expect(typeof intl.Segmenter).toBe('function');
      expect(intl.Segmenter).not.toBe(nodesOwn);
      expect(countGraphemes(devanagariName)).toBe(60);
      expect([...devanagariName].length).toBeGreaterThan(60);
      expect(countGraphemes('x́̂̃̄')).toBe(1);
      expect(countGraphemes('')).toBe(0);

      // The schema starts and applies its rules with it.
      const schema = profileInputSchema({ currentYear: 2026, countGraphemes });
      expect(schema.safeParse({ displayName: devanagariName }).success).toBe(true);
      expect(schema.safeParse({ displayName: `${devanagariName}कि` }).success).toBe(false);
      expect(schema.safeParse({ displayName: `Asha‮Rao` }).success).toBe(false);
    });
  });

  it('counts as the engine’s own Intl.Segmenter does, where there is one', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { countGraphemes } = require('../forms/countGraphemes') as typeof Counting;
      const own = new Intl.Segmenter('en', { granularity: 'grapheme' });
      for (const text of [devanagariName, 'José Núñez', '王小明', 'அன்பு', '👩‍👩‍👧 family']) {
        expect([text, countGraphemes(text)]).toEqual([text, [...own.segment(text)].length]);
      }
    });
  });
});
