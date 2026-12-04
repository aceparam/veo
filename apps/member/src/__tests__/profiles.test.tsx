// Tasks 3.1, 3.3 and 3.4 of add-member-profiles, on Android and iOS: the
// "Your profile" screen, the members list, one profile, and the switch.
// The scenarios are those of specs/member-profiles. Every name is made up.
import type { Profile } from '@app/contract';
import { currentYearInIndia } from '@app/contract';
import { createTranslator } from '@app/i18n';
import { screen, waitFor } from '@testing-library/react-native';

import { MemberProfileScreen } from '../screens/MemberProfileScreen';
import { renderApp, testPlatform } from '../test-support/renderApp';
import { announcements, openUrlSpy } from '../test-support/spies';
import type { StubApi, StubApiOptions } from '../test-support/stubApi';
import {
  answers,
  currentDocuments,
  otherProfiles,
  ownProfileId,
  stubApi,
} from '../test-support/stubApi';
import { user } from '../test-support/user';

const { t } = createTranslator('en');

const field = (label: string) => screen.getByLabelText(label);
const nameField = () => field(t('member.profile.displayName.label'));
const employerField = () => field(t('member.profile.formerEmployer.label'));
const roleField = () => field(t('member.profile.role.label'));
const yearField = () => field(t('member.profile.yearLeft.label'));
const agreementBox = () =>
  screen.getByRole('checkbox', { name: t('member.profile.agreement.label') });
const button = (name: string) => screen.getByRole('button', { name });
const link = (name: string) => screen.getByRole('link', { name });
const saveButton = () => button(t('member.profile.save'));

const on = (options: StubApiOptions = {}) => stubApi({ profilesOn: true, ...options });

async function openProfile(api: StubApi) {
  await renderApp(api, { path: '/profile' });
  await screen.findByTestId('profile-screen');
}

/** The profile routes the app asked for, as `GET /v1/profile`. */
const profileRequests = (api: StubApi) =>
  api.requests.map(({ route }) => route).filter((route) => /\/v1\/(profile|members)/.test(route));

describe(`profiles on ${testPlatform}`, () => {
  describe('while profiles are off', () => {
    it('shows no profile or members control at home or on the account, and asks nothing about profiles', async () => {
      const api = stubApi();
      await renderApp(api);
      await screen.findByTestId('home-screen');
      expect(screen.queryByText(t('member.home.profile'))).not.toBeOnTheScreen();
      expect(screen.queryByText(t('member.home.members'))).not.toBeOnTheScreen();

      await user().press(link(t('member.home.account')));
      await screen.findByTestId('account-screen');
      expect(screen.queryByTestId('profile-link')).not.toBeOnTheScreen();
      expect(profileRequests(api)).toEqual([]);
    });

    it.each(['/profile', '/members', `/members/${otherProfiles[0]!.id}`])(
      'takes %s home',
      async (path) => {
        const api = stubApi();
        await renderApp(api, { path });
        await screen.findByTestId('home-screen');
        expect(profileRequests(api)).toEqual([]);
      },
    );
  });

  describe('while profiles are on', () => {
    it('links home to the profile and the list, and makes no extra request to show them', async () => {
      const api = on();
      await renderApp(api);
      await screen.findByTestId('home-screen');

      expect(link(t('member.home.profile'))).toBeOnTheScreen();
      expect(link(t('member.home.members'))).toBeOnTheScreen();
      expect(api.requests.map(({ route }) => route).sort()).toEqual([
        'GET /v1/account',
        'GET /v1/config',
      ]);
    });

    it('takes someone who is not signed in home, to sign in, without asking for any profile', async () => {
      const api = on({ signedIn: false });
      await renderApp(api, { path: '/members' });
      await screen.findByTestId('sign-in-screen');
      expect(profileRequests(api)).toEqual([]);
    });
  });

  describe('"Your profile"', () => {
    it('says who sees it, needs only a name, starts empty with every optional field marked, and the box unticked', async () => {
      await openProfile(on());

      for (const key of [
        'member.profile.whoSees',
        'member.profile.onlyName',
        'member.profile.notChecked',
      ] as const) {
        expect(screen.getByText(t(key))).toBeOnTheScreen();
      }
      for (const input of [nameField(), employerField(), roleField(), yearField()]) {
        expect(input).toHaveDisplayValue('');
      }
      // Three optional fields, each marked as such.
      expect(screen.getAllByText(t('member.profile.optional'))).toHaveLength(2);
      expect(screen.getByText(t('member.profile.yearLeft.advice'))).toBeOnTheScreen();
      expect(t('member.profile.yearLeft.advice')).toMatch(/^Optional\./);
      expect(agreementBox()).not.toBeChecked();
      // Before the box: the copy kept of a removed profile, and both documents.
      expect(
        screen.getByText(t('member.profile.agreement.removedKept', { days: 180 })),
      ).toBeOnTheScreen();
      expect(link(t('member.profile.agreement.rulesLink'))).toBeOnTheScreen();
      expect(link(t('member.profile.agreement.noticeLink'))).toBeOnTheScreen();
      expect(t('member.profile.agreement.label')).toMatch(
        /^I agree to the rules for profiles in the terms, and that .+ may store my profile and show it to every signed-in member, as the privacy notice says\.$/,
      );
    });

    it('"Saving without agreeing": saves nothing, marks the box, and keeps what was typed', async () => {
      const api = on();
      await openProfile(api);
      await user().type(nameField(), 'Asha Rao');
      await user().type(roleField(), 'Engineer');

      await user().press(saveButton());

      expect(api.requestsTo('PUT /v1/profile')).toEqual([]);
      expect(screen.getByText(t('member.profile.agreement.missing'))).toBeOnTheScreen();
      expect(announcements().at(-1)).toBe(t('member.profile.agreement.missing'));
      expect(nameField()).toHaveDisplayValue('Asha Rao');
      expect(roleField()).toHaveDisplayValue('Engineer');
    });

    it('saves with the agreement at the versions in force, says "Saved", and lists the agreement on the account', async () => {
      const api = on();
      await openProfile(api);
      await user().type(nameField(), '  Asha Rao ');
      await user().type(yearField(), '2019');
      await user().press(agreementBox());
      await user().press(saveButton());

      await screen.findByText(t('member.profile.saved'));
      expect(announcements()).toContain(t('member.profile.saved'));
      expect(api.requestsTo('PUT /v1/profile').map(({ body }) => body)).toEqual([
        {
          displayName: 'Asha Rao',
          formerEmployer: null,
          role: null,
          yearLeft: 2019,
          agreement: {
            terms: currentDocuments.terms.version,
            privacyNotice: currentDocuments.privacyNotice.version,
          },
        },
      ]);
      // Agreed once: the box is gone, and the account was read again.
      expect(screen.queryByRole('checkbox')).not.toBeOnTheScreen();
      await waitFor(() => expect(api.requestsTo('GET /v1/account')).toHaveLength(2));

      await user().press(link(t('member.profile.home')));
      await user().press(link(t('member.home.account')));
      await screen.findByTestId('account-screen');
      expect(screen.getByTestId('agreement-profileShownToMembers')).toHaveTextContent(
        new RegExp(t('member.account.agreements.profileShownToMembers')),
      );
      expect(link(t('member.account.profile'))).toBeOnTheScreen();
    });

    it('"A field too long": names the limit beside the role, keeps the others, and sends nothing', async () => {
      const api = on();
      await openProfile(api);
      await user().type(nameField(), 'Asha Rao');
      await user().paste(roleField(), 'r'.repeat(81));
      await user().press(agreementBox());
      await user().press(saveButton());

      expect(screen.getByText(t('member.profile.error.tooLong', { max: 80 }))).toBeOnTheScreen();
      expect(api.requestsTo('PUT /v1/profile')).toEqual([]);
      expect(nameField()).toHaveDisplayValue('Asha Rao');
      expect(agreementBox()).toBeChecked();
    });

    it('"A name in an Indian script": 60 characters with joiners, more code points, is sent as typed', async () => {
      const api = on();
      await openProfile(api);
      // क्‍ष is one character as people see it, four code points.
      const name = 'क्‍ष'.repeat(60);
      await user().paste(nameField(), name);
      await user().press(agreementBox());
      await user().press(saveButton());

      await screen.findByText(t('member.profile.saved'));
      expect(api.requestsTo('PUT /v1/profile')[0]?.body).toMatchObject({ displayName: name });
    });

    it.each([
      ['a year in the future', yearField, '2999', 'year'],
      ['a year that is not four digits', yearField, '19', 'year'],
      ['a name of invisible characters', nameField, '⁣⁣', 'notAllowedCharacter'],
      ['a name that reverses the text after it', nameField, 'Asha ‮oar', 'notAllowedCharacter'],
      ['a reserved name', nameField, 'Admin', 'reserved'],
    ] as const)('refuses %s beside the field, saving nothing', async (_name, input, text, kind) => {
      const api = on();
      await openProfile(api);
      if (input !== nameField) await user().type(nameField(), 'Asha Rao');
      await user().paste(input(), text);
      await user().press(agreementBox());
      await user().press(saveButton());

      const message =
        kind === 'year'
          ? t('member.profile.error.year', {
              earliest: 1960,
              latest: currentYearInIndia(new Date()),
            })
          : t(`member.profile.error.${kind}`);
      expect(screen.getByText(message)).toBeOnTheScreen();
      expect(announcements().at(-1)).toBe(message);
      expect(api.requestsTo('PUT /v1/profile')).toEqual([]);
    });

    it('"No network while saving": says so, keeps what was typed, and saves nothing', async () => {
      const api = on();
      await openProfile(api);
      await user().type(nameField(), 'Asha Rao');
      await user().press(agreementBox());
      api.on('PUT /v1/profile', answers.noNetwork());
      await user().press(saveButton());

      await screen.findByText(t('member.cannotConnect.body'));
      expect(screen.queryByText(t('member.profile.saved'))).not.toBeOnTheScreen();
      expect(nameField()).toHaveDisplayValue('Asha Rao');
      expect(agreementBox()).toBeChecked();
      expect(api.ownProfile).toBeNull();
    });

    it('"Session ended while editing": saves nothing, goes to sign in, and does not claim it was saved', async () => {
      const api = on();
      await openProfile(api);
      await user().type(nameField(), 'Asha Rao');
      await user().press(agreementBox());
      api.endSession();
      await user().press(saveButton());

      await screen.findByTestId('sign-in-again');
      expect(announcements()).not.toContain(t('member.profile.saved'));
      expect(api.ownProfile).toBeNull();
    });

    it('"Editing": shows the stored profile, asks no agreement again, and sends what changed', async () => {
      const own: Profile = { id: ownProfileId, displayName: 'Asha Rao', role: 'Engineer' };
      const api = on({ ownProfile: own });
      await openProfile(api);

      expect(nameField()).toHaveDisplayValue('Asha Rao');
      expect(roleField()).toHaveDisplayValue('Engineer');
      expect(screen.queryByRole('checkbox')).not.toBeOnTheScreen();
      await user().clear(roleField());
      await user().type(roleField(), 'Manager');
      await user().press(saveButton());

      await screen.findByText(t('member.profile.saved'));
      expect(api.requestsTo('PUT /v1/profile')[0]?.body).toEqual({
        displayName: 'Asha Rao',
        formerEmployer: null,
        role: 'Manager',
        yearLeft: null,
      });
    });

    it('"A version that needs fresh agreement": asks again with the box, keeping the edit', async () => {
      const api = on({ ownProfile: { id: ownProfileId, displayName: 'Asha Rao' } });
      api.on(
        'PUT /v1/profile',
        answers.error(400, 'invalid_request', {
          fields: [{ field: 'agreement', message: 'Agree again.' }],
        }),
      );
      await openProfile(api);
      await user().type(roleField(), 'Engineer');
      await user().press(saveButton());

      await screen.findByText(t('member.profile.agreement.again'));
      expect(agreementBox()).not.toBeChecked();
      expect(roleField()).toHaveDisplayValue('Engineer');
      // The documents were read again, so the agreement is to the current ones.
      expect(api.requestsTo('GET /v1/config')).toHaveLength(2);
    });

    it('says when to try again after too many saves', async () => {
      const api = on({ ownProfile: { id: ownProfileId, displayName: 'Asha Rao' } });
      api.on(
        'PUT /v1/profile',
        answers.error(429, 'too_many_requests', { retryAfterSeconds: 600 }),
      );
      await openProfile(api);
      await user().press(saveButton());

      expect(
        await screen.findByText(t('member.error.tooManyRequests.many', { minutes: 10 })),
      ).toBeOnTheScreen();
    });

    it('"Deleting only the profile": asks first, then deletes it and its agreement, says "Deleted", and the account stays', async () => {
      const api = on({ ownProfile: { id: ownProfileId, displayName: 'Asha Rao' } });
      await openProfile(api);

      await user().press(button(t('member.profile.delete')));
      expect(screen.getByText(t('member.profile.deleteConfirm.body'))).toBeOnTheScreen();
      expect(api.requestsTo('DELETE /v1/profile')).toEqual([]);
      // Changing one's mind deletes nothing.
      await user().press(button(t('member.profile.deleteConfirm.no')));
      expect(api.requestsTo('DELETE /v1/profile')).toEqual([]);

      await user().press(button(t('member.profile.delete')));
      await user().press(button(t('member.profile.deleteConfirm.yes')));

      await screen.findByText(t('member.profile.deleted'));
      expect(announcements()).toContain(t('member.profile.deleted'));
      expect(api.requestsTo('DELETE /v1/profile')).toHaveLength(1);
      expect(api.ownProfile).toBeNull();
      expect(nameField()).toHaveDisplayValue('');
      // A new profile needs the agreement again.
      expect(agreementBox()).not.toBeChecked();
      expect(api.requestsTo('DELETE /v1/account')).toEqual([]);
    });

    it('"Switched off while the app is open": a save answered not_available drops every control and goes home', async () => {
      const api = on();
      await openProfile(api);
      api.switchProfilesOff();
      await user().type(nameField(), 'Asha Rao');
      await user().press(agreementBox());
      await user().press(saveButton());

      await screen.findByTestId('home-screen');
      expect(screen.queryByText(t('member.home.profile'))).not.toBeOnTheScreen();
      expect(screen.queryByText(t('member.home.members'))).not.toBeOnTheScreen();
    });

    it('offers to try again when the profile cannot be read', async () => {
      const api = on();
      api.on('GET /v1/profile', answers.noNetwork());
      await renderApp(api, { path: '/profile' });
      await screen.findByText(t('member.cannotConnect.body'));

      api.reset('GET /v1/profile');
      await user().press(button(t('member.profile.retry')));
      await screen.findByTestId('profile-screen');
    });
  });

  describe('the members list and one profile', () => {
    it('"The members list": shows each member in the order given, each field its own text, each entry not checked', async () => {
      await renderApp(on({ others: otherProfiles }), { path: '/members' });
      await screen.findByTestId('members-count');

      const entries = screen.getAllByTestId('member-entry');
      expect(entries).toHaveLength(3);
      const [first] = entries;
      expect(first).toHaveAccessibleName(
        [
          'Bina Shah',
          'Example Bank',
          t('member.members.entry.yearLeft', { year: 2019 }),
          t('member.members.entry.notChecked'),
        ].join(' '),
      );
      // Each field is a piece of text of its own, never joined into one string.
      expect(screen.getByText('Bina Shah')).toBeOnTheScreen();
      expect(screen.getByText('Example Bank')).toBeOnTheScreen();
      // The list never shows a role.
      expect(screen.queryByText('Branch manager')).not.toBeOnTheScreen();
      expect(screen.getAllByText(t('member.members.entry.notChecked'))).toHaveLength(3);
      expect(screen.getByText(t('member.members.notChecked'))).toBeOnTheScreen();
    });

    it('says so when no member has a profile', async () => {
      await renderApp(on(), { path: '/members' });
      expect(await screen.findByText(t('member.members.empty'))).toBeOnTheScreen();
    });

    it('opens a profile with every field, "not checked", and a report that carries only its address', async () => {
      const api = on({ others: otherProfiles });
      await renderApp(api, { path: '/members' });
      await screen.findByTestId('members-count');
      await user().press(screen.getAllByTestId('member-entry')[2]!);

      await screen.findByTestId('member-profile-screen');
      for (const text of ['Deepa Nair', 'Example Steel', 'Engineer', '2021']) {
        expect(screen.getByText(text)).toBeOnTheScreen();
      }
      expect(screen.getByText(t('member.memberProfile.notChecked'))).toBeOnTheScreen();

      const opened = openUrlSpy().mockResolvedValue(undefined);
      await user().press(link(t('member.memberProfile.report')));
      expect(opened).toHaveBeenCalledWith('mailto:help@example.com?body=%2Fmembers%2Fp-3');
      // And the address as text, for a phone with no mail app.
      expect(
        screen.getByText(
          t('member.memberProfile.reportAddress', { contactAddress: 'help@example.com' }),
        ),
      ).toBeOnTheScreen();
    });

    it('"Back from a profile": shows the list again without loading it again', async () => {
      const api = on({ others: otherProfiles });
      await renderApp(api, { path: '/members' });
      await screen.findByTestId('members-count');
      await user().press(screen.getAllByTestId('member-entry')[0]!);
      await screen.findByTestId('member-profile-screen');

      await user().press(link(t('member.memberProfile.list')));
      await screen.findByTestId('members-count');
      expect(api.requestsTo('GET /v1/members')).toHaveLength(1);
      expect(screen.getAllByTestId('member-entry')).toHaveLength(3);
    });

    it('"A profile that no longer exists": one message, and the way back to the list', async () => {
      const api = on({ others: otherProfiles });
      await renderApp(api, { path: '/members' });
      await screen.findByTestId('members-count');
      api.removeProfile('p-1');
      await user().press(screen.getAllByTestId('member-entry')[0]!);

      await screen.findByTestId('member-profile-not-available-screen');
      expect(screen.getByText(t('member.memberProfile.notAvailable.body'))).toBeOnTheScreen();
      expect(link(t('member.memberProfile.list'))).toBeOnTheScreen();
    });

    it('answers an address that is not a profile the same way, sending the id as it is, encoded', async () => {
      const api = on({ others: otherProfiles });
      await renderApp(api, { path: '/members/not-a-profile' });

      await screen.findByTestId('member-profile-not-available-screen');
      expect(api.requestsTo('GET /v1/members/{profileId}')[0]?.url).toMatch(
        /\/v1\/members\/not-a-profile$/,
      );
    });

    // The router resolves `/members/%2E%2E` itself before any screen sees it;
    // the screen holds the rule all the same, for any other way an id arrives.
    it.each(['..', '.', ''])(
      'answers an id that no path can carry (%j) as not found, asking nothing',
      async (id) => {
        const api = on({ others: otherProfiles });
        await renderApp(api, { children: <MemberProfileScreen id={id} /> });

        await screen.findByTestId('member-profile-not-available-screen');
        expect(link(t('member.memberProfile.list'))).toBeOnTheScreen();
        expect(api.requestsTo('GET /v1/members/{profileId}')).toEqual([]);
      },
    );

    it('"Switched off while the app is open": the list answered not_available goes home, without profile controls', async () => {
      const api = on({ others: otherProfiles });
      await renderApp(api);
      await screen.findByTestId('home-screen');
      api.switchProfilesOff();
      await user().press(link(t('member.home.members')));

      await waitFor(() => expect(api.requestsTo('GET /v1/members')).toHaveLength(1));
      await screen.findByTestId('home-screen');
      expect(screen.queryByText(t('member.home.members'))).not.toBeOnTheScreen();
    });

    it('shows markup, a script address, a web address and a phone number as the plain text saved', async () => {
      const typed: Profile = {
        id: 'p-9',
        displayName: '<b>Esha</b> <img src=x onerror=alert(1)>',
        formerEmployer: 'javascript:alert(1)',
        role: 'https://example.com/me',
        yearLeft: 2020,
      };
      await renderApp(
        on({ others: [typed, { id: 'p-10', displayName: 'Call +91 98765 43210' }] }),
        {
          path: '/members/p-9',
        },
      );
      await screen.findByTestId('member-profile-screen');
      for (const text of [typed.displayName, typed.formerEmployer!, typed.role!]) {
        expect(screen.getByText(text)).toBeOnTheScreen();
      }
      // Nothing on the screen is a link but the report and the way back.
      expect(
        screen.getAllByRole('link').map((element) => element.props.accessibilityLabel as string),
      ).toEqual([t('member.memberProfile.report'), t('member.memberProfile.list')]);
    });
  });
});
