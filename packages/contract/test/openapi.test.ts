import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { apiPaths, routeErrorCodes, routes } from '../src/index.ts';
import type { JsonObject, JsonValue } from '../src/openapi.ts';
import { buildOpenApiDocument, serializeOpenApiDocument } from '../src/openapi.ts';

const baselineUrl = new URL('../openapi/v1.json', import.meta.url);

/** Every property in the document, at any depth, with the name it is declared under. */
function collectProperties(node: JsonValue, found: Array<[string, JsonValue]> = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectProperties(item, found);
  } else if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'properties' && value !== null && typeof value === 'object') {
        found.push(...Object.entries(value as JsonObject));
      }
      collectProperties(value, found);
    }
  }
  return found;
}

const isIdentifierName = (name: string) => /^(id|.*Ids?|cursor|.*Cursor)$/.test(name);

describe('published OpenAPI document', () => {
  it('matches the committed baseline, so regenerating produces no difference', () => {
    expect(serializeOpenApiDocument()).toBe(readFileSync(baselineUrl, 'utf8'));
  });

  it('is generated the same way every time', () => {
    expect(serializeOpenApiDocument()).toBe(serializeOpenApiDocument());
  });

  it('describes every route under the version prefix and nothing else', () => {
    const document = buildOpenApiDocument();
    expect(Object.keys(document.paths as JsonObject).sort()).toEqual(
      Object.values(apiPaths).sort(),
    );
    for (const path of Object.values(apiPaths)) expect(path.startsWith('/v1/')).toBe(true);
  });

  it('types identifiers and cursors as plain strings with no documented structure', () => {
    const identifiers = collectProperties(buildOpenApiDocument()).filter(([name]) =>
      isIdentifierName(name),
    );
    expect(identifiers.map(([name]) => name)).toContain('requestId');
    for (const [, schema] of identifiers) {
      const { description: _description, ...rest } = schema as JsonObject;
      expect(rest).toEqual({ type: 'string' });
    }

    const headers = (buildOpenApiDocument().components as JsonObject).headers as JsonObject;
    const { description: _description, ...requestIdHeader } = (headers.RequestId as JsonObject)
      .schema as JsonObject;
    expect(requestIdHeader).toEqual({ type: 'string' });
  });

  it('does not forbid additional properties in any response, so additions stay compatible', () => {
    expect(serializeOpenApiDocument()).not.toContain('"additionalProperties": false');
  });
});

describe('routes', () => {
  it('needs no identification for the health routes', () => {
    expect(routes.health.clientIdentification).toBe('not_required');
    expect(routes.readiness.clientIdentification).toBe('not_required');
  });

  it('requires identification for configuration but never refuses an outdated app', () => {
    expect(routes.config.clientIdentification).toBe('required');
    expect(routes.config.minimumVersionEnforced).toBe(false);
    expect(routeErrorCodes(routes.config)).not.toContain('update_required');
    expect(routeErrorCodes(routes.config)).toContain('client_identification_required');
  });

  it('lets readiness answer not_ready and any route answer internal_error', () => {
    expect(routeErrorCodes(routes.readiness)).toContain('not_ready');
    for (const route of Object.values(routes)) {
      expect(routeErrorCodes(route)).toContain('internal_error');
    }
  });
});
