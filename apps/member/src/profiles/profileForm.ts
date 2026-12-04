// What the "Your profile" form checks before it sends anything, and the
// wording of each message. Imported by the profile screen alone, so that
// none of it is in the script every page loads.
//
// The rules are the contract's (`profileInputSchema`), the same ones the API
// applies; they are checked here only to answer faster, and the API's answer
// wins. Nothing here ever repeats what was typed.
import type { InvalidField, Profile, ProfileInput, ProfileTextProblem } from '@app/contract';
import {
  currentYearInIndia,
  PROFILE_EARLIEST_YEAR_LEFT,
  PROFILE_TEXT_LIMITS,
  profileInputSchema,
} from '@app/contract';

import { countGraphemes } from '../forms/countGraphemes';
import { t } from '../i18n';

/** The four fields, in the order the form shows them. */
export const profileFields = ['displayName', 'formerEmployer', 'role', 'yearLeft'] as const;
export type ProfileField = (typeof profileFields)[number];

/** What is typed into the form: text, as the fields hold it. */
export type ProfileValues = Readonly<Record<ProfileField, string>>;

/** Every field empty: how the form starts for a member without a profile. */
export const emptyValues: ProfileValues = {
  displayName: '',
  formerEmployer: '',
  role: '',
  yearLeft: '',
};

/** What is wrong with each field. A field that is fine is left out. */
export type FieldErrors = Partial<Record<ProfileField, string>>;

/** The form filled in from a stored profile. A field the member did not give stays empty. */
export function valuesOf(profile: Profile | null): ProfileValues {
  if (profile === null) return emptyValues;
  return {
    displayName: profile.displayName,
    formerEmployer: profile.formerEmployer ?? '',
    role: profile.role ?? '',
    yearLeft: profile.yearLeft === undefined ? '' : String(profile.yearLeft),
  };
}

function yearMessage(latest: number): string {
  return t('member.profile.error.year', { earliest: PROFILE_EARLIEST_YEAR_LEFT, latest });
}

function textMessage(field: Exclude<ProfileField, 'yearLeft'>, problem: unknown): string {
  switch (problem as ProfileTextProblem) {
    case 'too_long':
      return t('member.profile.error.tooLong', { max: PROFILE_TEXT_LIMITS[field] });
    case 'not_allowed_character':
      return t('member.profile.error.notAllowedCharacter');
    case 'too_many_marks':
      return t('member.profile.error.tooManyMarks');
    case 'no_letter':
      return t('member.profile.error.noLetter');
    case 'reserved':
      return t('member.profile.error.reserved');
    default:
      return t('member.profile.error.field');
  }
}

export type CheckedProfile =
  | { readonly ok: true; readonly input: Omit<ProfileInput, 'agreement'> }
  | { readonly ok: false; readonly errors: FieldErrors };

/**
 * Checks what was typed against the profile text rules, with the current
 * year in India by this device's clock. Gives what to send, with every
 * optional field that is empty sent as `null`, so it is cleared; or a
 * message for each field at fault, the first problem of each.
 */
export function checkProfile(values: ProfileValues, now: Date = new Date()): CheckedProfile {
  const errors: FieldErrors = {};
  const latest = currentYearInIndia(now);

  if (values.displayName.trim() === '') errors.displayName = t('member.profile.error.nameMissing');

  const yearText = values.yearLeft.trim();
  let yearLeft: number | null = null;
  if (yearText !== '') {
    if (/^\d{4}$/.test(yearText)) yearLeft = Number(yearText);
    else errors.yearLeft = yearMessage(latest);
  }

  const input = {
    displayName: values.displayName,
    formerEmployer: values.formerEmployer.trim() === '' ? null : values.formerEmployer,
    role: values.role.trim() === '' ? null : values.role,
    yearLeft,
  };
  const parsed = profileInputSchema({
    currentYear: latest,
    countGraphemes,
    productName: t('product.name'),
  }).safeParse(input);

  if (parsed.success) {
    if (Object.keys(errors).length > 0) return { ok: false, errors };
    const { agreement: _none, ...checked } = parsed.data;
    return { ok: true, input: checked };
  }
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (!profileFields.includes(field as ProfileField)) continue;
    const name = field as ProfileField;
    if (errors[name] !== undefined) continue;
    errors[name] =
      name === 'yearLeft'
        ? yearMessage(latest)
        : textMessage(name, (issue as { params?: { problem?: unknown } }).params?.problem);
  }
  return { ok: false, errors };
}

/**
 * The fields the API named in refusing a save, as messages. The API's
 * reasons are for developers, so each field gets the app's own words. The
 * agreement is reported separately, as `agreement`.
 */
export function refusedFields(fields: readonly InvalidField[]): {
  readonly errors: FieldErrors;
  readonly agreement: boolean;
} {
  const errors: FieldErrors = {};
  let agreement = false;
  for (const { field } of fields) {
    if (field === 'agreement') agreement = true;
    else if (profileFields.includes(field as ProfileField)) {
      errors[field as ProfileField] ??= t('member.profile.error.field');
    }
  }
  return { errors, agreement };
}
