import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { JsonObject } from '@app/contract/openapi';
import { buildOpenApiDocument } from '@app/contract/openapi';
import { afterAll, describe, expect, it } from 'vitest';

import type { CompatibilityResult } from '../scripts/contract-check/check.ts';
import {
  compareOpenApiDocuments,
  describeResult,
  severityOverrides,
} from '../scripts/contract-check/check.ts';
import { locateOasdiff, OASDIFF_VERSION, ToolError } from '../scripts/contract-check/tool.ts';
import { runNode } from './support/process.ts';

// These tests run oasdiff itself. If it is missing they fail, saying how to
// install it: a compatibility check that quietly does nothing is worse than
// none.

const committedBaseline = JSON.parse(
  readFileSync(fileURLToPath(import.meta.resolve('@app/contract/openapi/v1.json')), 'utf8'),
) as JsonObject;

/** The schema of a response body, by its name in the document. */
interface ObjectSchema {
  properties: Record<string, JsonObject>;
  required?: string[];
}

interface OpenApi {
  paths: Record<string, Record<string, { parameters?: JsonObject[]; responses: JsonObject }>>;
  components: { schemas: Record<string, ObjectSchema>; headers: JsonObject };
}

/** The baseline with one change made to it: the fixture for one case. */
function changed(change: (document: OpenApi) => void): OpenApi {
  const document = structuredClone(committedBaseline) as unknown as OpenApi;
  change(document);
  return document;
}

function compare(change: (document: OpenApi) => void): CompatibilityResult {
  return compareOpenApiDocuments(committedBaseline, changed(change));
}

const schemas = (document: OpenApi) => document.components.schemas;

const codeEnum = (document: OpenApi) =>
  schemas(document).ErrorResponse?.properties.code?.enum as string[];

/**
 * Every pattern a request is checked against, as [where, pattern], sorted:
 * walks each operation's `requestBody` and `parameters`, resolving each
 * local `$ref` (named then by what it refers to) and descending through
 * every nested value, so nothing depends on what a schema is called.
 */
function requestPatterns(document: JsonObject): Array<[string, string]> {
  const found = new Map<string, [string, string]>();
  const resolve = (ref: string): unknown => {
    if (!ref.startsWith('#/')) throw new Error(`Cannot follow the reference ${ref}.`);
    let target: unknown = document;
    for (const part of ref.slice(2).split('/')) {
      const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
      target = (target as Record<string, unknown> | undefined)?.[key];
    }
    if (target === undefined) throw new Error(`The reference ${ref} leads nowhere.`);
    return target;
  };
  const walk = (value: unknown, where: string, following: ReadonlySet<string>): void => {
    if (value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((inner, index) => walk(inner, `${where}.${index}`, following));
      return;
    }
    const object = value as Record<string, unknown>;
    if (typeof object.$ref === 'string') {
      const ref = object.$ref;
      if (following.has(ref)) return;
      walk(resolve(ref), ref.split('/').at(-1)!, new Set([...following, ref]));
    }
    if (typeof object.pattern === 'string') {
      found.set(`${where}\u0000${object.pattern}`, [where, object.pattern]);
    }
    for (const [key, inner] of Object.entries(object)) {
      if (key !== '$ref' && key !== 'pattern') walk(inner, `${where}.${key}`, following);
    }
  };
  const paths = (document as unknown as OpenApi).paths;
  for (const [path, operations] of Object.entries(paths)) {
    for (const [method, operation] of Object.entries(operations)) {
      const { requestBody, parameters } = operation as {
        requestBody?: unknown;
        parameters?: unknown;
      };
      walk(requestBody, `${method} ${path} requestBody`, new Set());
      walk(parameters, `${method} ${path} parameters`, new Set());
    }
  }
  return [...found.values()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

const EMAIL_PATTERN = '^[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\\.)+[A-Za-z]{2,}$';
// Widened from ^[0-9]{6}$ by harden-sign-in (decision 1): reviewed.
const CODE_PATTERN = '^[0-9 -]{6,20}$';
const SEMANTIC_VERSION_PATTERN =
  '^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-((?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)(?:\\.(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$';

/** The request patterns as last reviewed. Change one only with a review of the change. */
const REVIEWED_REQUEST_PATTERNS: Array<[string, string]> = [
  ['ClientVersion.schema', SEMANTIC_VERSION_PATTERN],
  ['DeleteAccountRequest.properties.code', CODE_PATTERN],
  ['SignInCodeRequest.properties.email', EMAIL_PATTERN],
  ['VerifySignInCodeRequest.properties.code', CODE_PATTERN],
  ['VerifySignInCodeRequest.properties.email', EMAIL_PATTERN],
];

describe('the contract compatibility check', () => {
  it(`uses the pinned oasdiff ${OASDIFF_VERSION}`, () => {
    expect(() => locateOasdiff()).not.toThrow();
  });

  it('passes when the generated document is the committed baseline', () => {
    const result = compareOpenApiDocuments(committedBaseline, buildOpenApiDocument());
    expect(result).toEqual({ compatible: true, breakingChanges: [] });
  });

  describe('passes for an additive change', () => {
    const additive: Array<[string, (document: OpenApi) => void]> = [
      [
        'an optional field added to a response',
        (document) => {
          schemas(document).ConfigResponse!.properties.supportUrl = { type: 'string' };
        },
      ],
      [
        'an optional field added inside a nested object',
        (document) => {
          const versions = schemas(document).ConfigResponse!.properties
            .minimumVersions as unknown as ObjectSchema;
          versions.properties.web = { type: 'string' };
        },
      ],
      [
        'a new route',
        (document) => {
          document.paths['/v1/groups'] = structuredClone(document.paths['/v1/health']!);
        },
      ],
      [
        'a new error code',
        (document) => {
          codeEnum(document).push('rate_limited');
        },
      ],
      [
        'a new optional request header',
        (document) => {
          document.paths['/v1/config']!.get!.parameters!.push({
            name: 'X-Client-Locale',
            in: 'header',
            required: false,
            schema: { type: 'string' },
          });
        },
      ],
    ];

    it.each(additive)('%s', (_name, change) => {
      const result = compare(change);
      expect(result.breakingChanges).toEqual([]);
      expect(result.compatible).toBe(true);
      expect(describeResult(result)).toContain('compatible');
    });
  });

  describe('fails, naming the difference, for a breaking change', () => {
    const breaking: Array<[string, (document: OpenApi) => void, string, RegExp]> = [
      [
        'a required response field removed',
        (document) => {
          const config = schemas(document).ConfigResponse!;
          delete config.properties.featureFlags;
          config.required = ['minimumVersions'];
        },
        'GET /v1/config',
        /removed the required property `featureFlags`/,
      ],
      [
        'an optional response field removed',
        (document) => {
          delete schemas(document).ErrorResponse!.properties.fields;
        },
        'GET /v1/config',
        /removed the optional property `fields`/,
      ],
      [
        'a nested response field removed',
        (document) => {
          const versions = schemas(document).ConfigResponse!.properties
            .minimumVersions as unknown as ObjectSchema;
          delete versions.properties.ios;
          versions.required = ['android'];
        },
        'GET /v1/config',
        /removed the required property `minimumVersions\/ios`/,
      ],
      [
        'a response field renamed',
        (document) => {
          const config = schemas(document).ConfigResponse!;
          config.properties.flags = config.properties.featureFlags!;
          delete config.properties.featureFlags;
          config.required = ['minimumVersions', 'flags'];
        },
        'GET /v1/config',
        /removed the required property `featureFlags`/,
      ],
      [
        'a route removed',
        (document) => {
          delete document.paths['/v1/config'];
        },
        'GET /v1/config',
        /path removed/i,
      ],
      [
        'a route renamed',
        (document) => {
          document.paths['/v1/status'] = document.paths['/v1/health']!;
          delete document.paths['/v1/health'];
        },
        'GET /v1/health',
        /path removed/i,
      ],
      [
        'the type of a response field changed',
        (document) => {
          const versions = schemas(document).ConfigResponse!.properties
            .minimumVersions as unknown as ObjectSchema;
          versions.properties.android = { type: 'integer' };
        },
        'GET /v1/config',
        /`minimumVersions\/android`.*`type` changed from `string` to `integer`/,
      ],
      [
        'an identifier given a different type',
        (document) => {
          schemas(document).ErrorResponse!.properties.requestId = { type: 'integer' };
        },
        'GET /v1/health',
        /`requestId`.*`type` changed from `string` to `integer`/,
      ],
      [
        'an error code removed',
        (document) => {
          const codes = codeEnum(document);
          codes.splice(codes.indexOf('update_required'), 1);
        },
        'GET /v1/config',
        /removed the `update_required` enum value/,
      ],
      [
        'an error code renamed',
        (document) => {
          const codes = codeEnum(document);
          codes[codes.indexOf('not_ready')] = 'unavailable';
        },
        'GET /v1/health/ready',
        /removed the `not_ready` enum value/,
      ],
      [
        'a response header removed',
        (document) => {
          const ok = document.paths['/v1/health']!.get!.responses['200'] as JsonObject;
          delete ok.headers;
        },
        'GET /v1/health',
        /X-Request-Id/,
      ],
      [
        'a new required request header',
        (document) => {
          document.paths['/v1/config']!.get!.parameters!.push({
            name: 'X-Client-Locale',
            in: 'header',
            required: true,
            schema: { type: 'string' },
          });
        },
        'GET /v1/config',
        /required `header` request parameter `X-Client-Locale`/,
      ],
      [
        'a platform no longer accepted',
        (document) => {
          const platform = document.paths['/v1/config']!.get!.parameters!;
          platform[0] = {
            name: 'X-Client-Platform',
            in: 'header',
            required: true,
            schema: { type: 'string', enum: ['android', 'web'] },
          };
        },
        'GET /v1/config',
        /removed the enum value `ios`/,
      ],
    ];

    it.each(breaking)('%s', (_name, change, route, difference) => {
      const result = compare(change);
      expect(result.compatible).toBe(false);

      const named = result.breakingChanges.filter(
        (found) => found.route === route && difference.test(found.description),
      );
      expect(
        named,
        `expected a breaking change on ${route} matching ${String(difference)}, got:\n${describeResult(result)}`,
      ).not.toEqual([]);

      const report = describeResult(result);
      expect(report).toContain('breaks compatibility');
      expect(report).toMatch(difference);
      expect(report).toContain(route);
    });
  });

  // The check lets a changed request pattern through (see severityOverrides),
  // because oasdiff cannot tell a widening from a narrowing. A person can,
  // so every request pattern is pinned here: changing one fails this test
  // until the change has been reviewed and the list below updated with it.
  // "Every" means every pattern reachable from what a client sends, whatever
  // its schema is called: each operation's request body and parameters,
  // following `$ref`s into the components and down through nested
  // properties, items and combinations.
  it('holds every request pattern to the reviewed list', () => {
    expect(requestPatterns(buildOpenApiDocument())).toEqual(REVIEWED_REQUEST_PATTERNS);
  });

  it('finds a request pattern however deep it is, so that narrowing one fails the pinning', () => {
    const document = structuredClone(buildOpenApiDocument()) as unknown as OpenApi;
    const profile = schemas(document).SaveProfileRequest!;
    // A pattern added to a field that had none narrows what it accepts.
    profile.properties.role = { ...profile.properties.role, pattern: '^[A-Za-z ]*$' };
    // So does one deep inside a nested object.
    const agreement = profile.properties.agreement as unknown as ObjectSchema;
    agreement.properties.terms = { ...agreement.properties.terms, pattern: '^v[0-9]+$' };
    // And a narrowed pattern in a schema whose name is not "...Request",
    // reached only through a $ref from a request body's array items.
    schemas(document).CodeText = { type: 'string', pattern: '^[0-9]{8}$' } as never;
    schemas(document).CheckInvitationRequest!.properties.extra = {
      type: 'array',
      items: { $ref: '#/components/schemas/CodeText' },
    };
    const found = requestPatterns(document as unknown as JsonObject);
    expect(found).not.toEqual(REVIEWED_REQUEST_PATTERNS);
    expect(found).toEqual(
      expect.arrayContaining([
        ['SaveProfileRequest.properties.role', '^[A-Za-z ]*$'],
        ['SaveProfileRequest.properties.agreement.properties.terms', '^v[0-9]+$'],
        ['CodeText', '^[0-9]{8}$'],
      ]),
    );
    // A pattern in a response is not a request pattern.
    const responses = structuredClone(buildOpenApiDocument()) as unknown as OpenApi;
    schemas(responses).ConfigResponse!.properties.supportUrl = { type: 'string', pattern: '^h' };
    expect(requestPatterns(responses as unknown as JsonObject)).toEqual(REVIEWED_REQUEST_PATTERNS);
  });

  it('passes the widening of the code pattern from six digits', () => {
    const sixDigits = changed((document) => {
      for (const name of ['DeleteAccountRequest', 'VerifySignInCodeRequest']) {
        schemas(document)[name]!.properties.code!.pattern = '^[0-9]{6}$';
      }
    });
    const generated = buildOpenApiDocument();
    expect(compareOpenApiDocuments(sixDigits, generated).breakingChanges).toEqual([]);
  });

  it('adjusts only checks that oasdiff has, and each adjustment changes the outcome', () => {
    const listing = execFileSync(locateOasdiff(), ['checks', 'changelog', '--format', 'json'], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    const defaults = new Map(
      (JSON.parse(listing) as Array<{ id: string; level: string }>).map((check) => [
        check.id,
        check.level,
      ]),
    );

    for (const { level, checks } of severityOverrides) {
      for (const check of checks) {
        // The check fails on warnings and errors, so an override matters only
        // if it moves a check across that line.
        const failsByDefault = defaults.get(check) === 'error' || defaults.get(check) === 'warning';
        expect(defaults.has(check), `${check} is not an oasdiff check`).toBe(true);
        expect(failsByDefault, `${check} is already ${defaults.get(check)}`).toBe(level === 'info');
      }
    }
  });

  it('passes for the time of the last purge added to the readiness answer, and would fail if it were taken away again', () => {
    // The document as it was before the field existed.
    const before = changed((document) => {
      const readiness = schemas(document).ReadinessResponse;
      expect(readiness?.properties).toHaveProperty('lastPurgeAt');
      expect(readiness?.required).toEqual(['status']);
      delete readiness?.properties.lastPurgeAt;
    });
    const generated = buildOpenApiDocument();

    expect(compareOpenApiDocuments(before, generated)).toMatchObject({ compatible: true });
    const removed = compareOpenApiDocuments(generated, before);
    expect(removed.compatible).toBe(false);
    expect(describeResult(removed)).toContain('lastPurgeAt');
  });

  it('reports a document that cannot be read as a failure to run, not as a verdict', () => {
    expect(() => compareOpenApiDocuments(committedBaseline, 'not an OpenAPI document')).toThrow(
      ToolError,
    );
  });
});

describe('the contract:check command', () => {
  const directory = mkdtempSync(join(tmpdir(), 'contract-check-test-'));
  afterAll(() => rmSync(directory, { recursive: true, force: true }));

  function fixture(name: string, change: (document: OpenApi) => void): string {
    const file = join(directory, `${name}.json`);
    writeFileSync(file, JSON.stringify(changed(change), null, 2));
    return file;
  }

  it('exits 0 for the contract as it is: the generated document against the committed baseline', async () => {
    const finished = await runNode('scripts/contract-check.ts');
    expect(finished.stderr).toBe('');
    expect(finished.exitCode).toBe(0);
    expect(finished.stdout).toContain('compatible with the baseline');
  });

  it('exits 0 for an added optional field', async () => {
    const candidate = fixture('added-optional-field', (document) => {
      schemas(document).ConfigResponse!.properties.supportUrl = { type: 'string' };
    });
    const finished = await runNode('scripts/contract-check.ts', {}, ['--candidate', candidate]);
    expect(finished.exitCode).toBe(0);
    expect(finished.stdout).toContain('compatible with the baseline');
  });

  it('exits 1 for a removed field and names it', async () => {
    const candidate = fixture('removed-field', (document) => {
      const config = schemas(document).ConfigResponse!;
      delete config.properties.featureFlags;
      config.required = ['minimumVersions'];
    });
    const finished = await runNode('scripts/contract-check.ts', {}, ['--candidate', candidate]);
    expect(finished.exitCode).toBe(1);
    expect(finished.stderr).toContain('breaks compatibility');
    expect(finished.stderr).toContain('GET /v1/config');
    expect(finished.stderr).toContain('removed the required property `featureFlags`');
  });

  it('exits 1 when the generated document has lost a route the baseline has', async () => {
    const baseline = fixture('baseline-with-one-more-route', (document) => {
      document.paths['/v1/groups'] = structuredClone(document.paths['/v1/health']!);
    });
    const finished = await runNode('scripts/contract-check.ts', {}, ['--baseline', baseline]);
    expect(finished.exitCode).toBe(1);
    expect(finished.stderr).toContain('GET /v1/groups');
  });

  it('compares with the baseline at a git ref, and refuses a ref that does not exist', async () => {
    const atHead = await runNode('scripts/contract-check.ts', {}, ['--baseline-ref', 'HEAD']);
    expect(atHead.exitCode).toBe(0);

    const unknown = await runNode('scripts/contract-check.ts', {}, [
      '--baseline-ref',
      'no-such-ref',
    ]);
    expect(unknown.exitCode).toBe(2);
    expect(unknown.stderr).toContain('is not a git ref');
  });

  it('exits 2, not 0, when oasdiff is not the pinned version', async () => {
    const finished = await runNode('scripts/contract-check.ts', { OASDIFF_BIN: process.execPath });
    expect(finished.exitCode).toBe(2);
    expect(finished.stderr).toContain('The contract check could not run.');
    expect(finished.stderr).toContain(`oasdiff ${OASDIFF_VERSION} is required`);
  });
});
