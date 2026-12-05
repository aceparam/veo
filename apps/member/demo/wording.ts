import { createTranslator, en } from '@app/i18n';
import { demoEn } from '@app/i18n/demo';

/** The demo's own wording, from `@app/i18n/demo`. The app's screens keep using `src/i18n.ts`. */
export const { t } = createTranslator('en', { en: { ...en, ...demoEn } });
