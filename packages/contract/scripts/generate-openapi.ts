// Writes the OpenAPI document generated from the contract to openapi/v1.json,
// the committed baseline that the compatibility check compares against.
//
//   node scripts/generate-openapi.ts           write the document
//   node scripts/generate-openapi.ts --check   fail if the committed copy is stale
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { serializeOpenApiDocument } from '../src/openapi.ts';

const target = fileURLToPath(new URL('../openapi/v1.json', import.meta.url));
const generated = serializeOpenApiDocument();

if (process.argv.includes('--check')) {
  let committed = '';
  try {
    committed = readFileSync(target, 'utf8');
  } catch {
    // A missing file is reported the same way as a stale one.
  }
  if (committed !== generated) {
    console.error(
      'openapi/v1.json does not match the contract. Run `pnpm --filter @app/contract openapi:generate` and commit the result.',
    );
    process.exitCode = 1;
  } else {
    console.log('openapi/v1.json matches the contract.');
  }
} else {
  writeFileSync(target, generated);
  console.log(`Wrote ${target}`);
}
