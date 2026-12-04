import { z } from 'zod';

import { opaqueIdSchema } from './identifiers.ts';
import { documentVersionSchema } from './sign-in.ts';

/**
 * Profiles: what a member writes about themselves, and what other members
 * see of it (decisions 3 and 4 of `add-member-profiles`).
 *
 * The rules for the text are here, once, so that the app and the API apply
 * the same ones; the API checks again whatever the app checked, and its
 * answer wins. Two things differ between the places the rules run, and are
 * passed in rather than read here: the current year, which is the year in
 * India by the server's clock, and how characters are counted, which needs
 * `Intl.Segmenter`, missing on some engines (see `profileInputSchema`).
 */

/** The name of the feature flag in `GET /v1/config` that says whether profiles are on. */
export const FEATURE_PROFILES = 'profiles';

/**
 * How many characters each field may hold, counted as people see them: a
 * letter with its accents, or a syllable of an Indian script written with
 * joining characters, is one. Each field also has a hard ceiling of
 * `PROFILE_CODE_POINTS_PER_CHARACTER` times this in code points.
 */
export const PROFILE_TEXT_LIMITS = {
  displayName: 60,
  formerEmployer: 80,
  role: 80,
} as const;

/** The ceiling in code points of a field, as a multiple of its limit in characters. */
export const PROFILE_CODE_POINTS_PER_CHARACTER = 4;

/** The earliest year of leaving a profile may give. */
export const PROFILE_EARLIEST_YEAR_LEFT = 1960;

/** The most combining marks one character may carry. */
export const PROFILE_MAX_COMBINING_MARKS = 4;

/**
 * Names a display name may not be, whatever their capitals, spacing or
 * punctuation: they would read as the service speaking. The product's own
 * name is added by whoever builds the schema, because a build knows the
 * name it runs under.
 */
export const RESERVED_DISPLAY_NAMES = ['admin', 'support', 'team', 'official', 'verified'] as const;

/** Counts the characters of a text as people see them (extended grapheme clusters). */
export type GraphemeCounter = (text: string) => number;

/**
 * Counts characters with `Intl.Segmenter`. Node and every browser the
 * member app supports have it; Hermes, which runs the app on Android and
 * iOS, does not, so the app loads a polyfill there before calling this.
 * Throws when there is no `Intl.Segmenter` at all, rather than counting
 * something else.
 */
export function segmenterGraphemeCounter(): GraphemeCounter {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
    throw new Error('Intl.Segmenter is not available: load the polyfill before counting.');
  }
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
  return (text) => {
    let count = 0;
    for (const _segment of segmenter.segment(text)) count += 1;
    return count;
  };
}

/** India's offset from UTC, in minutes. India has one time zone and no daylight saving. */
const INDIA_UTC_OFFSET_MINUTES = 5 * 60 + 30;

/** The calendar year in India at a moment. */
export function currentYearInIndia(now: Date): number {
  return new Date(now.getTime() + INDIA_UTC_OFFSET_MINUTES * 60 * 1000).getUTCFullYear();
}

// ── The text rules ─────────────────────────────────────────────────────────

/**
 * Characters a field may not hold: controls (Cc), lone surrogates (Cs, so a
 * text that is not well-formed), private use (Co), unassigned code points
 * (Cn), line and paragraph separators (Zl, Zp), and every format character
 * (Cf) except the two joiners Indian scripts need, U+200C and U+200D. So the
 * characters that reverse or isolate the direction of text, invisible
 * characters and tag characters are all refused.
 */
const REFUSED_CHARACTER = /[\p{Cc}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}]|(?![\u200C\u200D])\p{Cf}/u;

/** A character class of code points and ranges, written as escapes. */
function codePointClass(ranges: readonly (readonly [number, number?])[]): string {
  const escape = (codePoint: number) => `\\u{${codePoint.toString(16)}}`;
  return `[${ranges
    .map(([from, to]) => (to === undefined ? escape(from) : `${escape(from)}-${escape(to)}`))
    .join('')}]`;
}

/**
 * The default-ignorable code points of Unicode 16 (the property
 * Default_Ignorable_Code_Point of DerivedCoreProperties.txt): characters a
 * font draws as nothing, such as the Hangul fillers U+115F, U+1160, U+3164
 * and U+FFA0, which are letters, the combining grapheme joiner U+034F and
 * the variation selectors. Written out rather than as `\p{DI}`, so that the
 * rule is the same on every engine that runs it, Hermes included; a test
 * holds it to the property as Node knows it. Built from code points, since
 * several of these combine with what comes before them and cannot be
 * written plainly in a class.
 */
export const DEFAULT_IGNORABLE = new RegExp(
  codePointClass([
    [0xad],
    [0x34f],
    [0x61c],
    [0x115f, 0x1160],
    [0x17b4, 0x17b5],
    [0x180b, 0x180f],
    [0x200b, 0x200f],
    [0x202a, 0x202e],
    [0x2060, 0x206f],
    [0x3164],
    [0xfe00, 0xfe0f],
    [0xfeff],
    [0xffa0],
    [0xfff0, 0xfff8],
    [0x1bca0, 0x1bca3],
    [0x1d173, 0x1d17a],
    [0xe0000, 0xe0fff],
  ]),
  'u',
);

/** The two joiners Indian scripts need: U+200C and U+200D. */
const JOINERS = codePointClass([[0x200c, 0x200d]]);
/** The two selectors that choose how an emoji or a symbol is drawn: U+FE0E and U+FE0F. */
const PRESENTATION_SELECTORS = codePointClass([[0xfe0e, 0xfe0f]]);

/**
 * A default-ignorable character a field may not hold: all of them but the
 * joiners and the presentation selectors, which are allowed only straight
 * after a character that is drawn, so that an emoji such as a red heart
 * keeps its colour but a selector cannot stand alone, follow a space,
 * a joiner or another selector.
 */
const REFUSED_IGNORABLE = new RegExp(
  [
    `(?!${JOINERS}|${PRESENTATION_SELECTORS})${DEFAULT_IGNORABLE.source}`,
    `(?:^|\\s|${JOINERS}|${PRESENTATION_SELECTORS})${PRESENTATION_SELECTORS}`,
  ].join('|'),
  'u',
);

/**
 * Characters that are not default-ignorable but are drawn as a blank all
 * the same, and so would make a name that cannot be seen: the braille
 * pattern blank U+2800.
 */
const BLANK_CHARACTER = /\u2800/u;

/** A run of combining marks. */
const COMBINING_MARKS = /\p{M}+/gu;

/** A letter or a digit, of any script, that is drawn: not one of the default-ignorable fillers. */
const LETTER_OR_DIGIT = new RegExp(`(?!${DEFAULT_IGNORABLE.source})[\\p{L}\\p{N}]`, 'u');

/** What is left of a name to compare with the reserved names: its letters and digits, folded. */
function reservedForm(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** The NFC form of a field, without spaces at either end: what is checked and stored. */
export function normaliseProfileText(text: string): string {
  return text.normalize('NFC').trim();
}

/** Why a field's text is refused. The message names the rule and never repeats the text. */
export type ProfileTextProblem =
  'not_allowed_character' | 'too_many_marks' | 'too_long' | 'no_letter' | 'reserved';

/** The message sent with each problem. For developers: the app words its own from the code. */
export const profileTextProblemMessages = {
  not_allowed_character: 'Holds a character that is not allowed: one that hides or reorders text.',
  too_many_marks: `A character carries more than ${String(PROFILE_MAX_COMBINING_MARKS)} combining marks.`,
  too_long: 'Too long.',
  no_letter: 'Needs at least one letter or digit.',
  reserved: 'Is a name reserved for the service.',
} as const satisfies Record<ProfileTextProblem, string>;

export interface ProfileTextRules {
  readonly countGraphemes: GraphemeCounter;
  /** The most characters, as people see them. */
  readonly maxCharacters: number;
  /** For the display name: needs a letter or digit, and is not a reserved name. */
  readonly name?: { readonly reserved: readonly string[] };
}

/**
 * The problems with one field's text, already normalised; empty when it is
 * allowed. The order is the order they are reported in.
 */
export function profileTextProblems(text: string, rules: ProfileTextRules): ProfileTextProblem[] {
  const problems: ProfileTextProblem[] = [];
  if (REFUSED_CHARACTER.test(text) || REFUSED_IGNORABLE.test(text) || BLANK_CHARACTER.test(text)) {
    problems.push('not_allowed_character');
  }
  for (const [run] of text.matchAll(COMBINING_MARKS)) {
    if ([...run].length > PROFILE_MAX_COMBINING_MARKS) {
      problems.push('too_many_marks');
      break;
    }
  }
  const codePoints = [...text].length;
  if (
    codePoints > rules.maxCharacters * PROFILE_CODE_POINTS_PER_CHARACTER ||
    // Counted only below the ceiling, so a huge text is never segmented.
    rules.countGraphemes(text) > rules.maxCharacters
  ) {
    problems.push('too_long');
  }
  if (rules.name) {
    if (!LETTER_OR_DIGIT.test(text)) problems.push('no_letter');
    const form = reservedForm(text);
    if (form !== '' && rules.name.reserved.some((name) => reservedForm(name) === form)) {
      problems.push('reserved');
    }
  }
  return problems;
}

// ── Requests and answers ───────────────────────────────────────────────────

export interface ProfileInputOptions {
  /** The current year in India: `currentYearInIndia(now)`. The server's answer wins. */
  readonly currentYear: number;
  readonly countGraphemes: GraphemeCounter;
  /** The name the product runs under, which no display name may be. */
  readonly productName?: string;
}

/**
 * The agreement a member gives before their first profile is saved, and
 * again when a new version of the documents asks for it: that the profile
 * may be shown to every signed-in member. It carries the versions of the
 * terms and the privacy notice the member was shown, from `GET /v1/config`,
 * as the sign-up agreements do.
 */
export const profileAgreementSchema = z.strictObject({
  terms: documentVersionSchema.meta({
    description: 'Version of the terms shown when the member agreed: documents.terms.',
  }),
  privacyNotice: documentVersionSchema.meta({
    description:
      'Version of the privacy notice shown when the member agreed: documents.privacyNotice.',
  }),
});
export type ProfileAgreement = z.infer<typeof profileAgreementSchema>;

/**
 * `PUT /v1/profile`: the fields to change. A field left out keeps its
 * stored value, `null` clears an optional one, and the display name is
 * required when the profile is created. Text is normalised to NFC and
 * trimmed; an optional field that is empty afterwards is cleared.
 *
 * Built with what differs between the places it runs: see
 * `ProfileInputOptions`.
 */
export function profileInputSchema(options: ProfileInputOptions) {
  const reserved = [
    ...RESERVED_DISPLAY_NAMES,
    ...(options.productName === undefined ? [] : [options.productName]),
  ];

  const text = (field: keyof typeof PROFILE_TEXT_LIMITS, isName: boolean) =>
    z
      .string()
      .transform(normaliseProfileText)
      .superRefine((value, context) => {
        const problems = profileTextProblems(value, {
          countGraphemes: options.countGraphemes,
          maxCharacters: PROFILE_TEXT_LIMITS[field],
          ...(isName ? { name: { reserved } } : {}),
        });
        for (const problem of problems) {
          context.addIssue({
            code: 'custom',
            message: profileTextProblemMessages[problem],
            params: { problem },
          });
        }
      });

  /** An optional field: empty after trimming means cleared. */
  const optionalText = (field: 'formerEmployer' | 'role') =>
    z
      .union([text(field, false), z.null()])
      .transform((value) => (value === '' ? null : value))
      .optional();

  return z.strictObject({
    displayName: text('displayName', true).optional(),
    formerEmployer: optionalText('formerEmployer'),
    role: optionalText('role'),
    yearLeft: z
      .union([
        z
          .number()
          .int()
          .min(PROFILE_EARLIEST_YEAR_LEFT)
          .max(options.currentYear, { message: 'Later than the current year in India.' }),
        z.null(),
      ])
      .optional(),
    agreement: profileAgreementSchema.optional(),
  });
}
export type ProfileInput = z.input<ReturnType<typeof profileInputSchema>>;
export type ParsedProfileInput = z.output<ReturnType<typeof profileInputSchema>>;

/**
 * The schema `PUT /v1/profile` is published with. It has the shape of
 * `profileInputSchema` and none of its rules, which depend on the year and
 * on how characters are counted; the server applies them.
 */
export const profileInputShapeSchema = z.strictObject({
  displayName: z
    .string()
    .optional()
    .meta({
      description: `Required when the profile is created. Up to ${String(PROFILE_TEXT_LIMITS.displayName)} characters as people see them; at least one letter or digit.`,
    }),
  formerEmployer: z
    .string()
    .nullable()
    .optional()
    .meta({
      description: `Up to ${String(PROFILE_TEXT_LIMITS.formerEmployer)} characters. null or empty clears it.`,
    }),
  role: z
    .string()
    .nullable()
    .optional()
    .meta({
      description: `Up to ${String(PROFILE_TEXT_LIMITS.role)} characters. null or empty clears it.`,
    }),
  yearLeft: z
    .number()
    .int()
    .nullable()
    .optional()
    .meta({
      description: `From ${String(PROFILE_EARLIEST_YEAR_LEFT)} to the current year in India. null clears it.`,
    }),
  agreement: profileAgreementSchema.optional().meta({
    description:
      'Required before the first save, and again when a new version of the documents asks for it.',
  }),
});

/**
 * A profile as members see it. A field the member did not give is absent.
 * It never holds the member's email address, account or the times the
 * profile was created or changed.
 */
export const profileSchema = z.object({
  id: opaqueIdSchema,
  displayName: z.string(),
  formerEmployer: z.string().optional(),
  role: z.string().optional(),
  yearLeft: z.number().int().optional(),
});
export type Profile = z.infer<typeof profileSchema>;

/** `GET /v1/profile`: the signed-in member's own profile, or `null` when there is none. */
export const ownProfileResponseSchema = z.object({
  profile: profileSchema.nullable(),
});
export type OwnProfileResponse = z.infer<typeof ownProfileResponseSchema>;

/** One entry of the members list: no role, which only the whole profile shows. */
export const memberListEntrySchema = profileSchema.pick({
  id: true,
  displayName: true,
  formerEmployer: true,
  yearLeft: true,
});
export type MemberListEntry = z.infer<typeof memberListEntrySchema>;

/** The most entries `GET /v1/members` returns. There is no paging yet. */
export const MEMBERS_LIST_MAX = 500;

/** `GET /v1/members`: the members with a profile, by display name. */
export const membersResponseSchema = z.object({
  members: z.array(memberListEntrySchema),
});
export type MembersResponse = z.infer<typeof membersResponseSchema>;
