import { describe, expect, it } from 'vitest';

import {
  documentDetailPlaceholders,
  documentDetailSettings,
  readDocumentDetails,
} from '../src/documents/index.ts';
import {
  RESPONSIBLE_PERSON_CITY_PLACEHOLDER,
  RESPONSIBLE_PERSON_CITY_SETTING,
  RESPONSIBLE_PERSON_DETAIL_MAX_LENGTH,
  RESPONSIBLE_PERSON_DETAIL_RULE,
  RESPONSIBLE_PERSON_NAME_PLACEHOLDER,
  RESPONSIBLE_PERSON_NAME_SETTING,
  responsiblePersonDetailProblem,
  responsiblePersonNameOrPlaceholder,
} from '../src/index.ts';

// The name and city of the person responsible for the service are settings
// of a build, written nowhere in the repository. This holds what a supplied
// one may be, for the tool that builds a deployment, for the documents and
// for the member app's sign-up screen alike. Every name here is made up.

describe('the settings for the person responsible', () => {
  it('are named once, and are the ones the documents read', () => {
    expect(RESPONSIBLE_PERSON_NAME_SETTING).toBe('RESPONSIBLE_PERSON_NAME');
    expect(RESPONSIBLE_PERSON_CITY_SETTING).toBe('RESPONSIBLE_PERSON_CITY');
    expect(documentDetailSettings.responsibleName).toBe(RESPONSIBLE_PERSON_NAME_SETTING);
    expect(documentDetailSettings.responsibleCity).toBe(RESPONSIBLE_PERSON_CITY_SETTING);
  });

  it('have one placeholder each, which the documents and the sign-up screen both show', () => {
    expect(RESPONSIBLE_PERSON_NAME_PLACEHOLDER).toBe('[full name]');
    expect(RESPONSIBLE_PERSON_CITY_PLACEHOLDER).toBe('[city]');
    expect(documentDetailPlaceholders.responsibleName).toBe(RESPONSIBLE_PERSON_NAME_PLACEHOLDER);
    expect(documentDetailPlaceholders.responsibleCity).toBe(RESPONSIBLE_PERSON_CITY_PLACEHOLDER);
  });

  it.each([
    'Asha Example Person',
    'A. K. Example',
    "D'Example",
    'Asha-Devi Example',
    'Aśa Example',
    'आशा उदाहरण',
    'Example City',
    'X',
  ])('accept "%s"', (value) => {
    expect(responsiblePersonDetailProblem(value)).toBeNull();
  });

  it.each([
    ['nothing', ''],
    ['only a space', ' '],
    ['a space before', ' Asha Example'],
    ['a space after', 'Asha Example '],
    ['two spaces together', 'Asha  Example'],
    ['a line break', 'Asha\nExample'],
    ['a tab', 'Asha\tExample'],
    ['a placeholder', RESPONSIBLE_PERSON_NAME_PLACEHOLDER],
    ['a brace', 'Asha {name}'],
    ['markup', '<b>Asha</b>'],
    ['a digit', 'Asha Example 2'],
    ['an address', 'asha@example.com'],
    ['a quotation mark', 'Asha "Example"'],
    ['a dollar sign', 'Asha $HOME'],
    ['a hash', 'Asha # Example'],
    ['an equals sign', 'NAME=Asha'],
    ['a comma', 'Example, Asha'],
    ['a word that starts with a hyphen', 'Asha -Example'],
  ])('refuse %s', (_what, value) => {
    expect(responsiblePersonDetailProblem(value)).toBe('characters');
  });

  it('refuse a name or city of more than 100 characters, and say what is allowed in one sentence', () => {
    expect(RESPONSIBLE_PERSON_DETAIL_MAX_LENGTH).toBe(100);
    expect(responsiblePersonDetailProblem('a'.repeat(100))).toBeNull();
    expect(responsiblePersonDetailProblem('a'.repeat(101))).toBe('too_long');
    expect(RESPONSIBLE_PERSON_DETAIL_RULE).toBe(
      'may hold only letters, full stops, apostrophes and hyphens, in words joined by single spaces, and at most 100 characters',
    );
  });

  it('give the name a build supplied, and the placeholder for anything else', () => {
    expect(responsiblePersonNameOrPlaceholder('Asha Example Person')).toBe('Asha Example Person');
    expect(responsiblePersonNameOrPlaceholder('  Asha Example Person  ')).toBe(
      'Asha Example Person',
    );
    for (const nothing of [undefined, null, '', '   ', 7, {}, '[full name]', 'Asha <b>']) {
      expect(responsiblePersonNameOrPlaceholder(nothing)).toBe('[full name]');
    }
  });

  it('are refused by the documents exactly when the build tool would refuse them', () => {
    const settings = {
      RESPONSIBLE_PERSON_NAME: 'Asha Example Person',
      RESPONSIBLE_PERSON_CITY: 'Example City',
      CONTACT_EMAIL: 'help@example.com',
      CONTACT_REPLY_DAYS: '3',
    };
    expect(readDocumentDetails(settings).placeholders).toEqual([]);
    for (const value of ['Asha Example 2', 'Asha  Example', '[full name]', 'a'.repeat(101)]) {
      expect(responsiblePersonDetailProblem(value)).not.toBeNull();
      expect(
        readDocumentDetails({ ...settings, RESPONSIBLE_PERSON_NAME: value }).placeholders,
      ).toEqual(['responsibleName']);
      expect(
        readDocumentDetails({ ...settings, RESPONSIBLE_PERSON_CITY: value }).placeholders,
      ).toEqual(['responsibleCity']);
    }
  });
});
