// Task 4.6 (mobile). Jest has no layout engine, so these tests cannot measure
// pixels. They prove what can be proved from the rendered tree: the size the
// buttons are given, and that nothing is able to cut text off when the system
// font is at its largest. Seeing it on a phone is task 9.1.
import { createTranslator } from '@app/i18n';
import { screen } from '@testing-library/react-native';
import { Dimensions, PixelRatio } from 'react-native';

import { expectTextCanGrowWithoutBeingCutOff, styleOf } from '../test-support/layout';
import { renderApp, testPlatform } from '../test-support/renderApp';
import type { StubApi } from '../test-support/stubApi';
import { memberAccount, stubApi } from '../test-support/stubApi';

const { t } = createTranslator('en');

/**
 * The largest text size each system offers: 200 percent on Android 14 and
 * later, and the largest of the accessibility sizes on iOS (53 points where
 * the default is 17).
 */
const largestFontScale = { android: 2, ios: 53 / 17 }[testPlatform];

const storeButtonLabel = t(`member.updateRequired.action.${testPlatform}`);

function useLargestFontScale() {
  jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(largestFontScale);
  const realGet = Dimensions.get.bind(Dimensions);
  jest
    .spyOn(Dimensions, 'get')
    .mockImplementation((dimension) => ({ ...realGet(dimension), fontScale: largestFontScale }));
}

const screens: [name: string, testID: string, arrange: (api: StubApi) => void, text: string[]][] = [
  [
    'home',
    'home-screen',
    (api) => api.respondWithConfig(),
    ['member.home.title', 'member.home.signedInAs', 'member.home.body', 'member.home.account'],
  ],
  [
    'cannot-connect',
    'cannot-connect-screen',
    (api) => api.failWithNoNetwork(),
    ['member.cannotConnect.title', 'member.cannotConnect.body', 'member.cannotConnect.retry'],
  ],
  [
    'update-required',
    'update-required-screen',
    (api) => api.respondWithError(426, 'update_required'),
    [
      'member.updateRequired.title',
      'member.updateRequired.body',
      `member.updateRequired.action.${testPlatform}`,
    ],
  ],
];

describe(`large text on ${testPlatform}`, () => {
  beforeEach(useLargestFontScale);

  it.each(screens)(
    'the %s screen shows all of its text at the largest font scale',
    async (_name, testID, arrange, keys) => {
      const api = stubApi();
      arrange(api);
      await renderApp(api);
      const shown = await screen.findByTestId(testID);

      expect(PixelRatio.getFontScale()).toBe(largestFontScale);

      // Every message is there in full: the exact catalogue wording, not a shortened form.
      for (const key of keys as Parameters<typeof t>[0][]) {
        expect(screen.getByText(t(key, { email: memberAccount.email }))).toBeOnTheScreen();
      }
      // And nothing around it can truncate it or stop it growing.
      const texts = expectTextCanGrowWithoutBeingCutOff(shown);
      expect(texts).toHaveLength(keys.length);
    },
  );

  it.each([
    ['retry', (api: StubApi) => api.failWithNoNetwork(), t('member.cannotConnect.retry')],
    ['update', (api: StubApi) => api.respondWithError(426, 'update_required'), storeButtonLabel],
  ])(
    'the %s button is at least 48 by 48 density-independent pixels',
    async (_name, arrange, label) => {
      const api = stubApi();
      arrange(api);
      await renderApp(api);

      const style = styleOf(await screen.findByRole('button', { name: label }));
      expect(style.minWidth).toBeGreaterThanOrEqual(48);
      expect(style.minHeight).toBeGreaterThanOrEqual(48);
      // No fixed size or hit-area trick: the 48 is the button itself, and it can only grow.
      expect(style.width).toBeUndefined();
      expect(style.height).toBeUndefined();
      expect(style.maxHeight).toBeUndefined();
    },
  );
});
