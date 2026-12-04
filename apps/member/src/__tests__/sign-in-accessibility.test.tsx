// Task 6.6: what must hold for every screen added with sign-in. Every control
// has a role and a spoken name; messages about what is wrong are announced;
// touch targets are at least 48 by 48; every screen shows its full text at
// the largest font scale; and every word comes from the message catalogue.
//
// Jest has no layout engine and no screen reader. What TalkBack and VoiceOver
// actually say, and how a screen looks at the largest text size, still has to
// be checked on a phone (task 9.1).
import { screen } from '@testing-library/react-native';
import { Dimensions, PixelRatio } from 'react-native';

import {
  controlRoles,
  controlsIn,
  everythingSaidIn,
  expectTextCanGrowWithoutBeingCutOff,
  expectTouchTarget,
  wordsOf,
} from '../test-support/layout';
import { testPlatform } from '../test-support/renderApp';
import { profileScreenCases, signInScreenCases } from '../test-support/screenCases';
import { announcements } from '../test-support/spies';
import { isWordingOrOneOf } from '../test-support/wording';

/**
 * The largest text size each system offers: 200 percent on Android 14 and
 * later, and the largest of the accessibility sizes on iOS (53 points where
 * the default is 17).
 */
const largestFontScale = { android: 2, ios: 53 / 17 }[testPlatform];

function useLargestFontScale() {
  jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(largestFontScale);
  const realGet = Dimensions.get.bind(Dimensions);
  jest
    .spyOn(Dimensions, 'get')
    .mockImplementation((dimension) => ({ ...realGet(dimension), fontScale: largestFontScale }));
}

// The profile screens (add-member-profiles, task 3.2) are held to the same.
const everyCase = [...signInScreenCases, ...profileScreenCases];
const cases = everyCase.map((screenCase) => [screenCase.name, screenCase] as const);

describe(`every sign-in screen on ${testPlatform}`, () => {
  it('is covered: each screen of the app appears in the list at least once', () => {
    expect([...new Set(everyCase.map(({ testID }) => testID))].sort()).toEqual([
      'account-deleted-screen',
      'account-screen',
      'code-screen',
      'delete-account-code-screen',
      'delete-account-screen',
      'home-screen',
      'invitation-checking-screen',
      'invitation-not-valid-screen',
      'invitation-screen',
      'member-profile-not-available-screen',
      'member-profile-screen',
      'members-screen',
      'profile-loading-screen',
      'profile-screen',
      'sign-in-screen',
      'sign-up-screen',
      'sign-up-unavailable-screen',
    ]);
  });

  describe.each(cases)('%s', (_name, screenCase) => {
    it('gives every control a role and a spoken name', async () => {
      await screenCase.open();
      const shown = screen.getByTestId(screenCase.testID);

      for (const control of controlsIn(shown)) {
        if (control.type === 'TextInput') {
          // A field is announced as one by the system; its name is its label.
          expect(control).toHaveAccessibleName(/\S/);
          expect(screen.getByText(control.props.accessibilityLabel as string)).toBeOnTheScreen();
        } else {
          expect(controlRoles).toContain(control.props.accessibilityRole ?? control.props.role);
          expect(control).toHaveAccessibleName(/\S/);
        }
      }
      // And nothing can be pressed that is not such a control.
      const pressable = shown.queryAll((element) => typeof element.props.onClick === 'function');
      for (const element of pressable) expect(controlsIn(shown)).toContain(element);
    });

    it('names each control by the words a person sees on it', async () => {
      await screenCase.open();
      const shown = screen.getByTestId(screenCase.testID);

      for (const control of controlsIn(shown).filter(({ type }) => type !== 'TextInput')) {
        const words = everythingSaidIn(control).join(' ');
        expect(control).toHaveAccessibleName(words);
      }
    });

    it('offers every control a target of at least 48 by 48', async () => {
      await screenCase.open();

      for (const control of controlsIn(screen.getByTestId(screenCase.testID))) {
        expectTouchTarget(control);
      }
    });

    it('shows its full text at the largest font scale', async () => {
      useLargestFontScale();
      await screenCase.open();
      const shown = screen.getByTestId(screenCase.testID);
      expect(PixelRatio.getFontScale()).toBe(largestFontScale);

      // Nothing around any text or field can truncate it or stop it growing.
      const texts = expectTextCanGrowWithoutBeingCutOff(shown);
      expect(texts.length).toBeGreaterThan(0);
      // And each message is there in full: the whole of a catalogue entry,
      // not a shortened form.
      for (const text of texts) {
        expect([wordsOf(text), isWordingOrOneOf(wordsOf(text), screenCase.values ?? [])]).toEqual([
          wordsOf(text),
          true,
        ]);
      }
    });

    it('has a heading, announced to the screen reader when the screen appears', async () => {
      await screenCase.open();
      const shown = screen.getByTestId(screenCase.testID);

      const headings = shown.queryAll(
        (element) => element.type === 'Text' && element.props.accessibilityRole === 'header',
      );
      expect(headings.length).toBeGreaterThanOrEqual(1);
      const title = wordsOf(headings[0]!);
      // The screen's own announcement says its heading, or what the screen is
      // there to say when that is more useful than the heading.
      const screenAnnouncements = announcements().filter(
        (message) => message.includes(title) || everythingSaidIn(shown).includes(message),
      );
      expect(screenAnnouncements.length).toBeGreaterThanOrEqual(1);
    });

    if (screenCase.errors) {
      it('shows each message about what is wrong, and announces it', async () => {
        await screenCase.open();
        const shown = screen.getByTestId(screenCase.testID);

        const said = everythingSaidIn(shown);
        for (const message of screenCase.errors ?? []) expect(said).toContain(message);
        // One announcement carries every message that appeared together.
        expect(announcements().at(-1)).toBe((screenCase.errors ?? []).join(' '));
      });
    }
  });
});
