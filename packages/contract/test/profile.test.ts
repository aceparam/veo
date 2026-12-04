import { describe, expect, it } from 'vitest';

import type { RouteDefinition } from '../src/index.ts';
import {
  currentYearInIndia,
  DEFAULT_IGNORABLE,
  errorStatus,
  fillPath,
  isPathParameterValue,
  memberListEntrySchema,
  normaliseProfileText,
  PROFILE_CODE_POINTS_PER_CHARACTER,
  PROFILE_TEXT_LIMITS,
  profileInputSchema,
  profileSchema,
  profileTextProblems,
  routeErrorCodes,
  routeKey,
  routes,
  segmenterGraphemeCounter,
} from '../src/index.ts';

// The text rules of decision 4 of add-member-profiles, and the scenarios of
// "Profile text rules" in specs/member-profiles. Names and words here are
// made up.

const countGraphemes = segmenterGraphemeCounter();
const schema = profileInputSchema({ currentYear: 2026, countGraphemes, productName: 'Example' });

const codePoints = (text: string) => [...text].length;

/** The fields of a refusal, and the rule each broke, in the order reported. */
function refusal(input: unknown): { field: string; problem: unknown; message: string }[] {
  const parsed = schema.safeParse(input);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => ({
    field: issue.path.join('.'),
    problem: (issue as { params?: { problem?: unknown } }).params?.problem,
    message: issue.message,
  }));
}

const ZWJ = '‍';
const ZWNJ = '‌';

/**
 * A Devanagari name of exactly 60 characters as people see them, with both
 * joiners. Each joiner ends a cluster before a space, so every version of
 * the Unicode rules counts it the same way.
 */
const devanagariName = `क्${ZWJ} ${'कि'.repeat(28)} क्${ZWNJ} ${'कि'.repeat(27)}`;

describe('a profile’s text', () => {
  it('saves a 60-character Devanagari name with joining characters exactly as typed, though it has more code points', () => {
    expect(countGraphemes(devanagariName)).toBe(60);
    expect(codePoints(devanagariName)).toBeGreaterThan(60);
    expect(codePoints(devanagariName)).toBeLessThanOrEqual(60 * PROFILE_CODE_POINTS_PER_CHARACTER);
    const parsed = schema.parse({ displayName: devanagariName });
    expect(parsed.displayName).toBe(devanagariName.normalize('NFC'));
    expect(parsed.displayName).toContain(ZWJ);
    expect(parsed.displayName).toContain(ZWNJ);
    // One more character is one too many.
    expect(refusal({ displayName: `${devanagariName}कि` })).toEqual([
      { field: 'displayName', problem: 'too_long', message: 'Too long.' },
    ]);
  });

  it('counts characters as people see them, and holds a ceiling in code points', () => {
    expect(schema.safeParse({ role: 'r'.repeat(80) }).success).toBe(true);
    // "A role of 81 characters": refused, and only the role is named.
    expect(refusal({ displayName: 'Asha Rao', role: 'r'.repeat(81) })).toEqual([
      { field: 'role', problem: 'too_long', message: 'Too long.' },
    ]);
    // A letter with four marks is one character of five code points. (No
    // precomposed form exists, so NFC leaves the marks as they are.)
    const heavy = `x${'́̂̃̄'}`;
    expect(countGraphemes(heavy)).toBe(1);
    expect(schema.safeParse({ formerEmployer: heavy.repeat(64) }).success).toBe(true);
    // 65 of them are 325 code points: past the ceiling of 4 × 80, though only 65 characters.
    expect(refusal({ formerEmployer: heavy.repeat(65) }).map((issue) => issue.problem)).toEqual([
      'too_long',
    ]);
    // Five marks on one character are refused, however few characters.
    expect(refusal({ formerEmployer: `${heavy}̅` }).map((issue) => issue.problem)).toEqual([
      'too_many_marks',
    ]);
    // Past four code points a character, the text is refused without being counted.
    const counted: string[] = [];
    const counting = profileTextProblems('x'.repeat(4 * 60 + 1), {
      countGraphemes: (text) => {
        counted.push(text);
        return 1;
      },
      maxCharacters: 60,
    });
    expect(counting).toEqual(['too_long']);
    expect(counted).toEqual([]);
  });

  it('normalises to NFC and trims, and clears an optional field left empty', () => {
    const decomposed = 'Amélie';
    expect(schema.parse({ displayName: `  ${decomposed}  ` }).displayName).toBe('Amélie');
    expect(normaliseProfileText(' a ')).toBe('a');
    expect(schema.parse({ formerEmployer: '   ', role: null })).toEqual({
      formerEmployer: null,
      role: null,
    });
  });

  it('refuses a name made only of invisible characters', () => {
    for (const invisible of [ZWJ, `${ZWNJ}${ZWJ}`, '⁠', '­', '​​', '﻿']) {
      const problems = refusal({ displayName: invisible });
      expect(problems.length, JSON.stringify(invisible)).toBeGreaterThan(0);
      expect(problems.every((issue) => issue.field === 'displayName')).toBe(true);
    }
    expect(refusal({ displayName: ZWJ }).map((issue) => issue.problem)).toEqual(['no_letter']);
  });

  it('refuses a name made only of characters drawn as nothing, though some are letters', () => {
    // The Hangul fillers U+3164, U+115F, U+1160 and U+FFA0 are letters (Lo);
    // the braille pattern blank U+2800 is a symbol; the combining grapheme
    // joiner U+034F is a mark. Each is drawn as a blank (the security review
    // of task 2.7).
    for (const blank of ['\u3164', '\u115F', '\u1160', '\uFFA0', '\u2800', '\u034F']) {
      for (const name of [blank, blank.repeat(5), `${blank} ${blank}`]) {
        const problems = refusal({ displayName: name });
        expect(problems.length, blank.codePointAt(0)?.toString(16)).toBeGreaterThan(0);
        expect(problems.map((issue) => issue.problem)).toContain('not_allowed_character');
      }
      // Beside a visible name too, where it would pad or disguise it.
      expect(
        refusal({ displayName: `Asha${blank}Rao` }).map((issue) => issue.problem),
        blank.codePointAt(0)?.toString(16),
      ).toEqual(['not_allowed_character']);
    }
  });

  it('refuses every default-ignorable character but the two joiners and an emoji’s selector', () => {
    // The joiners, and the selectors when they follow a character, as here.
    const allowed = new Set([0x200c, 0x200d, 0xfe0e, 0xfe0f]);
    for (let code = 0; code <= 0x10ffff; code += 1) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const character = String.fromCodePoint(code);
      if (!/\p{Default_Ignorable_Code_Point}/u.test(character)) continue;
      const problems = profileTextProblems(`Asha${character}Rao`, {
        countGraphemes,
        maxCharacters: 60,
      });
      if (allowed.has(code)) expect(problems, code.toString(16)).toEqual([]);
      else expect(problems, code.toString(16)).toContain('not_allowed_character');
    }
  });

  it('writes out the default-ignorable characters exactly as Unicode lists them', () => {
    const differ: string[] = [];
    for (let code = 0; code <= 0x10ffff; code += 1) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const character = String.fromCodePoint(code);
      if (
        DEFAULT_IGNORABLE.test(character) !== /\p{Default_Ignorable_Code_Point}/u.test(character)
      ) {
        differ.push(code.toString(16));
      }
    }
    expect(differ).toEqual([]);
  });

  it('keeps an emoji’s presentation selector after it, and refuses one with nothing before it', () => {
    for (const name of ['Asha \u2764\uFE0F', 'Asha \u263A\uFE0E', 'Asha 1\uFE0F\u20E3']) {
      expect(schema.safeParse({ displayName: name }).success, JSON.stringify(name)).toBe(true);
    }
    for (const name of ['\uFE0FAsha', 'Asha \uFE0F', 'Asha\u2764\uFE0F\uFE0F', '\uFE0F']) {
      expect(
        refusal({ displayName: name }).map((issue) => issue.problem),
        JSON.stringify(name),
      ).toContain('not_allowed_character');
    }
  });

  it('refuses characters that reverse or isolate the direction of the text after them', () => {
    // RLO, LRO, RLE, LRE, PDF, RLI, LRI, FSI, PDI, and the marks RLM and LRM.
    for (const control of ['‮', '‭', '‫', '‪', '‬', '⁧', '⁦', '⁨', '⁩', '‏', '‎']) {
      expect(
        refusal({ displayName: `Asha${control}Rao` }).map((issue) => issue.problem),
        control.codePointAt(0)?.toString(16),
      ).toEqual(['not_allowed_character']);
    }
  });

  it('refuses controls, line breaks, private use, tags, unassigned code points and lone surrogates', () => {
    for (const bad of [
      'Asha\nRao',
      'Asha\tRao',
      'Asha\u0000',
      'Asha Rao',
      'Asha Rao',
      'Asha',
      'Asha\u{E0041}',
      'Asha\u{E01EF}x',
      'Asha͸',
      'Asha\uD800',
      'Asha\uDC00Rao',
    ]) {
      // A variation selector (E01EF) is a mark, not a format character, but is
      // default-ignorable, and refused as such (the security review of task 2.7).
      expect(
        refusal({ role: bad }).map((issue) => issue.problem),
        JSON.stringify(bad),
      ).toEqual(['not_allowed_character']);
    }
  });

  it('keeps the joiners Indian scripts need, and other scripts', () => {
    for (const name of ['न्‍न', 'ক্‌ষ', 'அன்பு', 'ഹ്‌ ന', 'José Núñez', '王小明', 'Asha Rao 2']) {
      expect(schema.safeParse({ displayName: name }).success, name).toBe(true);
    }
  });

  it('needs a letter or a digit in the name, and refuses the reserved names however they are written', () => {
    expect(refusal({ displayName: '---' }).map((issue) => issue.problem)).toEqual(['no_letter']);
    expect(refusal({ displayName: '' }).map((issue) => issue.problem)).toEqual(['no_letter']);
    for (const name of [
      'admin',
      'ADMIN',
      'Ad Min',
      'support.',
      'Team',
      'Ｏｆｆｉｃｉａｌ',
      'verified',
      'example',
    ]) {
      expect(
        refusal({ displayName: name }).map((issue) => issue.problem),
        name,
      ).toEqual(['reserved']);
    }
    // A name that only contains a reserved word is a name.
    expect(schema.safeParse({ displayName: 'Asha of the support team' }).success).toBe(true);
    // The reserved names are not refused in the other fields.
    expect(schema.safeParse({ role: 'Support' }).success).toBe(true);
  });

  it('takes a year from 1960 to the current year in India, and refuses a later one', () => {
    expect(schema.parse({ yearLeft: 1960 }).yearLeft).toBe(1960);
    expect(schema.parse({ yearLeft: 2026 }).yearLeft).toBe(2026);
    expect(schema.parse({ yearLeft: null }).yearLeft).toBeNull();
    for (const year of [1959, 2027, 2001.5, '2001']) {
      expect(
        refusal({ yearLeft: year }).map((issue) => issue.field),
        String(year),
      ).toEqual(['yearLeft']);
    }
    // 31 December 2026, 19:00 UTC, is already 2027 in India.
    expect(currentYearInIndia(new Date('2026-12-31T18:29:59.999Z'))).toBe(2026);
    expect(currentYearInIndia(new Date('2026-12-31T18:30:00.000Z'))).toBe(2027);
  });

  it('is strict, and never repeats the text it refuses', () => {
    expect(refusal({ displayName: 'Asha', note: 'x' }).map((issue) => issue.field)).toEqual(['']);
    expect(schema.safeParse({ displayName: null }).success).toBe(false);
    const secret = 'Asha‮secret-text';
    for (const issue of refusal({ displayName: secret, role: `${secret}${'x'.repeat(90)}` })) {
      expect(issue.message).not.toContain('secret');
    }
  });

  it('takes the agreement as the two versions shown, and nothing else', () => {
    expect(
      schema.parse({ displayName: 'Asha', agreement: { terms: 't1', privacyNotice: 'p1' } })
        .agreement,
    ).toEqual({ terms: 't1', privacyNotice: 'p1' });
    expect(schema.safeParse({ agreement: { terms: 't1' } }).success).toBe(false);
    expect(schema.safeParse({ agreement: true }).success).toBe(false);
  });

  it('has the limits the spec states', () => {
    expect(PROFILE_TEXT_LIMITS).toEqual({ displayName: 60, formerEmployer: 80, role: 80 });
  });
});

describe('a profile as members read it', () => {
  it('drops anything it does not define, such as an account or a time', () => {
    const fromServer = {
      id: 'p1',
      displayName: 'Asha',
      role: 'Engineer',
      memberId: 'm1',
      email: 'asha@example.com',
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    expect(profileSchema.parse(fromServer)).toEqual({
      id: 'p1',
      displayName: 'Asha',
      role: 'Engineer',
    });
    expect(memberListEntrySchema.parse(fromServer)).toEqual({ id: 'p1', displayName: 'Asha' });
  });
});

describe('the profile routes', () => {
  const definitions: Record<string, RouteDefinition> = routes;

  it('are the five the design names, each needing a session', () => {
    const profileRoutes = ['profile', 'saveProfile', 'deleteProfile', 'members', 'member'];
    expect(
      Object.fromEntries(
        profileRoutes.map((name) => [name, routeKey(definitions[name] ?? routes.config)]),
      ),
    ).toEqual({
      profile: 'GET /v1/profile',
      saveProfile: 'PUT /v1/profile',
      deleteProfile: 'DELETE /v1/profile',
      members: 'GET /v1/members',
      member: 'GET /v1/members/{profileId}',
    });
    for (const name of profileRoutes) expect(definitions[name]?.session, name).toBe('required');
  });

  it('answer not_available only where the switch applies: not the member’s own GET and DELETE', () => {
    const offerable = Object.entries(definitions)
      .filter(([, route]) => routeErrorCodes(route).includes('not_available'))
      .map(([name]) => name)
      .sort();
    expect(offerable).toEqual(['member', 'members', 'saveProfile']);
    expect(errorStatus.not_available).toBe(404);
  });

  it('never limit deleting a profile', () => {
    expect(routeErrorCodes(routes.deleteProfile)).not.toContain('too_many_requests');
  });
});

describe('a path with a parameter', () => {
  it('is filled in, encoded, so a value can add no segment, query or fragment', () => {
    expect(fillPath('/v1/members/{profileId}', { profileId: 'abc' })).toBe('/v1/members/abc');
    expect(fillPath('/v1/members/{profileId}', { profileId: '../account?x=1#y' })).toBe(
      '/v1/members/%2E%2E%2Faccount%3Fx%3D1%23y',
    );
    expect(fillPath('/v1/members/{profileId}', { profileId: '...' })).toBe('/v1/members/%2E%2E%2E');
    expect(fillPath('/v1/members/{profileId}', { profileId: 'a..' })).toBe('/v1/members/a%2E%2E');
    expect(() => fillPath('/v1/members/{profileId}', {})).toThrow('profileId');
    expect(fillPath('/v1/config')).toBe('/v1/config');
  });

  it('refuses a value that is exactly "." or "..", or empty, which encoding cannot stop naming another path', () => {
    // `%2E%2E` is `..` to a server that decodes it (RFC 3986, 2.3 and 6.2.2.2).
    for (const value of ['.', '..', '']) {
      expect(() => fillPath('/v1/members/{profileId}', { profileId: value }), value).toThrow(
        'profileId',
      );
      expect(isPathParameterValue(value), value).toBe(false);
    }
    for (const value of ['...', '.a', 'a.', '%2E%2E', '4f1c2b9e-0000-4000-8000-000000000001']) {
      expect(isPathParameterValue(value), value).toBe(true);
    }
  });
});
