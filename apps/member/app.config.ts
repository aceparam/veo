import { createTranslator, PRODUCT_NAME_SETTING, RESPONSIBLE_PERSON_NAME_SETTING } from '@app/i18n';
import type { ConfigContext, ExpoConfig } from 'expo/config';

// The display name is the product's name. A build that was given one in the
// setting PRODUCT_NAME carries that; every other build carries the message
// catalogue's own entry. Everything else is in app.json.
//
// The name a build was given also travels in `extra`, which is how the
// screens come to say it (src/i18n.ts): Expo compiles this configuration
// into the app. Nothing is added when no name is given, so a build without
// the setting is the build it always was.
//
// The name of the person responsible for the service travels the same way,
// from the setting RESPONSIBLE_PERSON_NAME, because the sign-up screen says
// who runs the service. A build that was given none shows a placeholder there.
// Neither name is written anywhere in the repository.
const environment = process.env as Record<string, string | undefined>;
const given = (setting: string): string | undefined => {
  const value = environment[setting]?.trim();
  return value === undefined || value === '' ? undefined : value;
};
const productName = given(PRODUCT_NAME_SETTING);
const responsibleName = given(RESPONSIBLE_PERSON_NAME_SETTING);
const supplied = {
  ...(productName === undefined ? {} : { productName }),
  ...(responsibleName === undefined ? {} : { responsibleName }),
};

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: createTranslator('en', undefined, { productName }).t('product.name'),
  slug: config.slug ?? 'member',
  ...(Object.keys(supplied).length === 0 ? {} : { extra: { ...config.extra, ...supplied } }),
});
