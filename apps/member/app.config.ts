import { createTranslator } from '@app/i18n';
import type { ConfigContext, ExpoConfig } from 'expo/config';

// The display name comes from the message catalogue, the one place the
// product name is written. Everything else is in app.json.
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: createTranslator('en').t('product.name'),
  slug: config.slug ?? 'member',
});
