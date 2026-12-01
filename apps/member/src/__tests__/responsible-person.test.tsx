import { en, RESPONSIBLE_PERSON_NAME_PLACEHOLDER } from '@app/i18n';
import { screen, within } from '@testing-library/react-native';

import { openSignUp } from '../test-support/journeys';
import { testPlatform } from '../test-support/renderApp';
import { stubApi } from '../test-support/stubApi';

// A build that was given the name of the person who runs the service (the
// setting RESPONSIBLE_PERSON_NAME, which app.config.ts puts into the
// configuration Expo compiles into the app) says that name on the sign-up
// screen, where a person is about to agree to something, and never the
// placeholder. The name here is made up; the real one is written nowhere in
// the repository. What a build without the setting shows is in
// sign-up.test.tsx.
const SUPPLIED_NAME = 'Asha Example Person';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { responsibleName: 'Asha Example Person' } } },
}));

describe(`a build that was given the name of the person responsible, on ${testPlatform}`, () => {
  it('opens the short notice of the sign-up screen with who runs the service', async () => {
    await openSignUp(stubApi({ signedIn: false }));

    const notice = within(screen.getByTestId('sign-up-notice'));
    expect(notice.getByTestId('sign-up-notice-who')).toHaveTextContent(
      `${en['product.name']} is run by one person, ${SUPPLIED_NAME}.`,
    );
    // Neither the placeholder nor anything else in brackets is on the screen.
    expect(RESPONSIBLE_PERSON_NAME_PLACEHOLDER).toBe('[full name]');
    expect(within(screen.getByTestId('sign-up-screen')).queryByText(/[[\]{}]/)).toBeNull();
  });
});
