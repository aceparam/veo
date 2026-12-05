import { SIGN_IN_CODE_LENGTH } from '@app/contract';
import { describe, expect, it } from 'vitest';

import {
  constantTimeEqual,
  dailyLimitKey,
  generateSecret,
  generateSignInCode,
  hashSecret,
  limitHash,
  PLACEHOLDER_SIGN_IN_CODE_KEY,
  SIGN_IN_CODE_KEY_MIN_LENGTH,
  signInCodeHmac,
} from '../src/modules/secrets/index.ts';
import { TEST_SIGN_IN_CODE_KEY } from './support/environment.ts';

const KEY = TEST_SIGN_IN_CODE_KEY;
const OTHER_KEY = 'another-test-only-key-0123456789-abcdefghijklmno';

describe('an invitation code or a session secret', () => {
  it('is 32 random bytes as URL-safe text', () => {
    const secret = generateSecret();
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(secret, 'base64url')).toHaveLength(32);
  });

  it('is different every time', () => {
    const secrets = new Set(Array.from({ length: 1000 }, generateSecret));
    expect(secrets.size).toBe(1000);
  });

  it('is stored as its SHA-256 hash, which is not the secret and does not contain it', () => {
    const secret = generateSecret();
    const stored = hashSecret(secret);
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(stored).not.toBe(secret);
    expect(stored).not.toContain(secret);
    expect(hashSecret(secret)).toBe(stored);
    expect(hashSecret(generateSecret())).not.toBe(stored);
  });

  it('hashes to the published SHA-256 value, so the stored form is what it is said to be', () => {
    // The SHA-256 test vector for "abc".
    expect(hashSecret('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('a sign-in code', () => {
  const SAMPLES = 60_000;
  const codes = Array.from({ length: SAMPLES }, generateSignInCode);

  const LENGTH = SIGN_IN_CODE_LENGTH;
  const RANGE = 10 ** LENGTH;

  it('always has SIGN_IN_CODE_LENGTH digits, with leading zeros kept', () => {
    const shape = new RegExp(`^[0-9]{${LENGTH}}$`);
    for (const code of codes) expect(code).toMatch(shape);
    expect(codes.some((code) => code.startsWith('0'))).toBe(true);
  });

  it('has every digit equally likely in every position', () => {
    // 6,000 expected per digit and position; the spread of a fair draw is
    // about 73, so 600 either way is never reached by chance and a remainder
    // bias (some digits a tenth more likely) would be.
    for (let position = 0; position < LENGTH; position += 1) {
      const counts = Array.from({ length: 10 }, () => 0);
      for (const code of codes) counts[Number(code[position])]! += 1;
      for (const count of counts) {
        expect(count).toBeGreaterThan(SAMPLES / 10 - 600);
        expect(count).toBeLessThan(SAMPLES / 10 + 600);
      }
    }
  });

  it('covers the whole range, low and high', () => {
    const numbers = codes.map(Number);
    expect(Math.min(...numbers)).toBeLessThan(RANGE / 1000);
    expect(Math.max(...numbers)).toBeGreaterThan(RANGE - RANGE / 1000);
  });

  it('is rarely repeated', () => {
    // 60,000 draws from a million (six digits): about 1,750 repeats expected by
    // chance; fewer with more digits.
    expect(new Set(codes).size).toBeGreaterThan(SAMPLES - 2500);
  });
});

describe('the stored form of a sign-in code', () => {
  const parts = { purpose: 'sign_in', email: 'asha@example.com', code: '012345' } as const;
  const stored = signInCodeHmac(KEY, parts);

  it('is an HMAC-SHA-256 that is not the code and does not contain it or the address', () => {
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(stored).not.toBe(parts.code);
    expect(stored).not.toContain(parts.code);
    expect(stored).not.toContain('asha');
  });

  it('is the same for the same purpose, address, code and key', () => {
    expect(signInCodeHmac(KEY, { ...parts })).toBe(stored);
  });

  it.each(['sign_up', 'delete_account'] as const)(
    'differs for the purpose %s, so a code cannot be used for another purpose',
    (purpose) => {
      expect(signInCodeHmac(KEY, { ...parts, purpose })).not.toBe(stored);
    },
  );

  it('differs for another address, so a code cannot be used for another address', () => {
    expect(signInCodeHmac(KEY, { ...parts, email: 'ravi@example.com' })).not.toBe(stored);
  });

  it('differs for another code and for another key', () => {
    expect(signInCodeHmac(KEY, { ...parts, code: '012346' })).not.toBe(stored);
    expect(signInCodeHmac(OTHER_KEY, parts)).not.toBe(stored);
  });

  it('keeps the parts apart: moving a character from one part to the next changes it', () => {
    const first = signInCodeHmac(KEY, {
      purpose: 'sign_in',
      email: 'a@example.com1',
      code: '23456',
    });
    const second = signInCodeHmac(KEY, {
      purpose: 'sign_in',
      email: 'a@example.com',
      code: '123456',
    });
    expect(first).not.toBe(second);
  });

  it('cannot be found by trying every code without the key', () => {
    const tried = new Set<string>();
    for (let code = 0; code < 2000; code += 1) {
      tried.add(signInCodeHmac(OTHER_KEY, { ...parts, code: String(code).padStart(6, '0') }));
    }
    expect(tried.has(signInCodeHmac(KEY, { ...parts, code: '000123' }))).toBe(false);
  });
});

describe('the key the limits hash with', () => {
  const monday = new Date('2026-12-07T10:00:00.000Z');

  it('is derived from the server secret and is not the secret', () => {
    const key = dailyLimitKey(KEY, monday);
    expect(key).toHaveLength(32);
    expect(key.toString('utf8')).not.toContain(KEY);
    expect(key.equals(Buffer.from(KEY, 'utf8'))).toBe(false);
    expect(key.equals(dailyLimitKey(OTHER_KEY, monday))).toBe(false);
  });

  it('is the same all day and different the next day', () => {
    const key = dailyLimitKey(KEY, monday);
    expect(key.equals(dailyLimitKey(KEY, new Date('2026-12-07T00:00:00.000Z')))).toBe(true);
    expect(key.equals(dailyLimitKey(KEY, new Date('2026-12-07T23:59:59.999Z')))).toBe(true);
    expect(key.equals(dailyLimitKey(KEY, new Date('2026-12-08T00:00:00.000Z')))).toBe(false);
    expect(key.equals(dailyLimitKey(KEY, new Date('2026-12-06T23:59:59.999Z')))).toBe(false);
  });

  it('is not the key a sign-in code is hashed with', () => {
    const asCodeKey = signInCodeHmac(KEY, {
      purpose: 'sign_in',
      email: 'rate-limit-key',
      code: '2026-12-07',
    });
    expect(dailyLimitKey(KEY, monday).toString('hex')).not.toBe(asCodeKey);
  });

  it('gives a stored form that holds neither the address nor the name of the limit', () => {
    const key = dailyLimitKey(KEY, monday);
    const stored = limitHash(key, 'address:sign_in', 'asha@example.com');
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(stored).not.toContain('asha');
    expect(stored).not.toContain('sign_in');
    expect(limitHash(key, 'address:sign_in', 'asha@example.com')).toBe(stored);
    expect(limitHash(key, 'address:delete_account', 'asha@example.com')).not.toBe(stored);
    expect(limitHash(key, 'address:sign_in', 'ravi@example.com')).not.toBe(stored);
    expect(
      limitHash(
        dailyLimitKey(KEY, new Date('2026-12-08T10:00:00.000Z')),
        'address:sign_in',
        'asha@example.com',
      ),
    ).not.toBe(stored);
  });
});

describe('comparing two stored forms', () => {
  it('says whether they are the same', () => {
    const stored = hashSecret('one');
    expect(constantTimeEqual(stored, hashSecret('one'))).toBe(true);
    expect(constantTimeEqual(stored, hashSecret('two'))).toBe(false);
  });

  it('treats values of different length as different, without throwing', () => {
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);
    expect(constantTimeEqual('', 'a')).toBe(false);
    expect(constantTimeEqual('', '')).toBe(true);
  });
});

describe('the server secret', () => {
  it('must have at least 32 characters, and the public placeholder has', () => {
    expect(SIGN_IN_CODE_KEY_MIN_LENGTH).toBe(32);
    expect(PLACEHOLDER_SIGN_IN_CODE_KEY.length).toBeGreaterThanOrEqual(32);
    expect(PLACEHOLDER_SIGN_IN_CODE_KEY).toContain('placeholder');
  });
});
