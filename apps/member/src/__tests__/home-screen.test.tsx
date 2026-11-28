import { createTranslator } from '@app/i18n';
import { render, screen } from '@testing-library/react-native';

import HomeScreen from '../app/index';

const { t } = createTranslator('en');

describe('home screen', () => {
  it('shows the product name as a heading, with wording from the catalogue', async () => {
    await render(<HomeScreen />);

    expect(screen.getByRole('header', { name: t('member.home.title') })).toBeOnTheScreen();
    expect(screen.getByText(t('member.home.body'))).toBeOnTheScreen();
  });
});
