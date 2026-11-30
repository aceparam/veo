import { createTranslator, PRODUCT_NAME_SETTING } from '@app/i18n';
import type { ConfigContext, ExpoConfig } from 'expo/config';

// The display name is the product's name. A build that was given one in the
// setting PRODUCT_NAME carries that; every other build carries the message
// catalogue's own entry. Everything else is in app.json.
//
// The name a build was given also travels in `extra`, which is how the
// screens come to say it (src/i18n.ts): Expo compiles this configuration
// into the app. Nothing is added when no name is given, so a build without
// the setting is the build it always was.
const supplied = (process.env as Record<string, string | undefined>)[PRODUCT_NAME_SETTING]?.trim();
const productName = supplied === undefined || supplied === '' ? undefined : supplied;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: createTranslator('en', undefined, { productName }).t('product.name'),
  slug: config.slug ?? 'member',
  ...(productName === undefined ? {} : { extra: { ...config.extra, productName } }),
});
