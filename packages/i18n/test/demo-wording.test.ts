import { describe, expect, it } from 'vitest';

import { demoEn } from '../src/demo/index.ts';
import { createTranslator, en } from '../src/index.ts';

// The wording of the clickable demo on the Pages preview. It is a catalogue
// of its own so that the member app's normal export carries none of it.

describe('the demo wording', () => {
  it('says on every screen that it is a demo with sample data, and that nothing is kept or emailed', () => {
    expect(demoEn['demo.banner']).toBe(
      'Demo with sample data — nothing is sent or kept, and no email is sent',
    );
  });

  it('shows the code on the screen instead of in an email', () => {
    const { t } = createTranslator('en', { en: { ...en, ...demoEn } });
    expect(t('demo.code', { code: '12345678' })).toBe('Demo code: 12345678');
  });

  it('keeps its keys apart from the app’s own, so the app cannot come to carry them', () => {
    for (const key of Object.keys(demoEn)) {
      expect(key.startsWith('demo.'), key).toBe(true);
      expect(Object.keys(en), key).not.toContain(key);
    }
  });

  it('names no product: the demo is shown under no name but the build’s', () => {
    for (const [key, message] of Object.entries(demoEn)) {
      expect(message, key).not.toContain(en['product.name']);
    }
  });
});
