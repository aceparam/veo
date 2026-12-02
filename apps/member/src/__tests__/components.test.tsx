import { render, screen, userEvent } from '@testing-library/react-native';

import { AppButton } from '../components/AppButton';
import { AppText } from '../components/AppText';
import { Screen } from '../components/Screen';
import { expectTextCanGrowWithoutBeingCutOff, styleOf } from '../test-support/layout';
import { testPlatform } from '../test-support/renderApp';
import { appSourceFiles } from '../test-support/sourceFiles';
import { announcements } from '../test-support/spies';
import { colors, typography } from '../theme/tokens';

describe(`shared components on ${testPlatform}`, () => {
  describe('AppText', () => {
    it.each(['title', 'body', 'button'] as const)(
      'never switches off or caps text scaling for the %s style',
      async (variant) => {
        await render(<AppText variant={variant}>Some words</AppText>);

        const text = screen.getByText('Some words');
        expect(text.props.allowFontScaling).not.toBe(false);
        expect(text.props.maxFontSizeMultiplier ?? null).toBeNull();
        expect(text.props.numberOfLines ?? null).toBeNull();
        expect(text.props.adjustsFontSizeToFit ?? false).toBe(false);
      },
    );

    it('uses sizes that the system text size scales', async () => {
      await render(<AppText>Some words</AppText>);

      // A plain number is a scalable size on Android and iOS.
      expect(typeof styleOf(screen.getByText('Some words')).fontSize).toBe('number');
      expect(typography.body.fontSize).toBeGreaterThanOrEqual(16);
    });

    it('exposes a title to screen readers as a heading', async () => {
      await render(<AppText variant="title">A title</AppText>);

      expect(screen.getByRole('header', { name: 'A title' })).toBeOnTheScreen();
    });

    it('does not expose body text as a heading', async () => {
      await render(<AppText>Some words</AppText>);

      expect(screen.queryByRole('header')).not.toBeOnTheScreen();
      expect(screen.getByText('Some words')).toHaveStyle({ color: colors.text });
    });
  });

  describe('AppButton', () => {
    it('is announced as a button named by its label', async () => {
      await render(<AppButton label="Try again" onPress={() => undefined} />);

      const button = screen.getByRole('button', { name: 'Try again' });
      expect(button).toHaveAccessibleName('Try again');
      expect(button).toBeEnabled();
    });

    it('does what it is for when pressed', async () => {
      const onPress = jest.fn();
      await render(<AppButton label="Try again" onPress={onPress} />);

      await userEvent.setup().press(screen.getByRole('button', { name: 'Try again' }));

      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('is at least 48 by 48 and has no fixed size, so it grows with its label', async () => {
      await render(<AppButton label="Try again" onPress={() => undefined} />);

      const style = styleOf(screen.getByRole('button', { name: 'Try again' }));
      expect(style.minWidth).toBeGreaterThanOrEqual(48);
      expect(style.minHeight).toBeGreaterThanOrEqual(48);
      expect(style.width).toBeUndefined();
      expect(style.height).toBeUndefined();
    });

    it('draws its label and background from colour tokens', async () => {
      await render(<AppButton label="Try again" onPress={() => undefined} />);

      expect(screen.getByRole('button', { name: 'Try again' })).toHaveStyle({
        backgroundColor: colors.primary,
      });
      expect(screen.getByText('Try again')).toHaveStyle({ color: colors.onPrimary });
    });
  });

  describe('Screen', () => {
    it('announces itself to the screen reader when it appears', async () => {
      await render(
        <Screen announcement="A new screen">
          <AppText>Some words</AppText>
        </Screen>,
      );

      expect(announcements()).toEqual(['A new screen']);
    });

    it('lets its content scroll, and fixes no height that could cut text off', async () => {
      await render(
        <Screen announcement="A new screen" testID="a-screen">
          <AppText variant="title">A title</AppText>
          <AppText>Some words</AppText>
        </Screen>,
      );

      const texts = expectTextCanGrowWithoutBeingCutOff(screen.getByTestId('a-screen'));
      expect(texts).toHaveLength(2);
      expect(screen.getByTestId('a-screen')).toHaveStyle({ backgroundColor: colors.background });
    });
  });

  describe('the app source', () => {
    // add-member-profiles, task 3.5. The lint rule `member/plain-text-only`
    // refuses the same; this also catches a name built or spread some other way.
    it('never puts markup into the page or lets the system make links of text', () => {
      const offenders = appSourceFiles()
        .filter(({ text }) =>
          /dangerouslySetInnerHTML|dataDetectorType|innerHTML|outerHTML|insertAdjacentHTML/.test(
            text,
          ),
        )
        .map(({ name }) => name);
      expect(offenders).toEqual([]);
    });

    it('keeps nothing of a profile on the device', () => {
      const profileCode = appSourceFiles().filter(({ name }) =>
        /^(profiles\/|screens\/(Profile|MembersList|MemberProfile)Screen|app\/(profile|members\/))/.test(
          name,
        ),
      );
      expect(profileCode.map(({ name }) => name).sort()).toEqual([
        'app/members/[id].tsx',
        'app/members/_layout.tsx',
        'app/members/index.tsx',
        'app/profile.tsx',
        'profiles/MembersContext.tsx',
        'profiles/profileForm.ts',
        'screens/MemberProfileScreen.tsx',
        'screens/MembersListScreen.tsx',
        'screens/ProfileScreen.tsx',
      ]);
      for (const { name, text } of profileCode) {
        expect([name, /Storage|secure-store|indexedDB|document\.cookie/.test(text)]).toEqual([
          name,
          false,
        ]);
      }
    });

    it('renders text only through AppText, so no screen can opt out of scaling', () => {
      const allowed = ['components/AppText.tsx', 'components/ScreenAnnouncer.tsx'];
      const offenders = appSourceFiles()
        .filter(({ name }) => !allowed.includes(name))
        .filter(({ text }) => /<Text[\s>]/.test(text))
        .map(({ name }) => name);
      expect(offenders).toEqual([]);
    });

    it('never mentions a setting that switches off, caps or works around text scaling', () => {
      const forbidden =
        /\b(allowFontScaling|maxFontSizeMultiplier|adjustsFontSizeToFit|minimumFontScale|numberOfLines|user-scalable|maximum-scale)\b/;
      const offenders = appSourceFiles()
        .filter(({ text }) => forbidden.test(text))
        .map(({ name }) => name);
      expect(offenders).toEqual([]);
    });
  });
});
