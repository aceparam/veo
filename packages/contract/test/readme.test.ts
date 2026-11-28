import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

// Each TypeScript block in the README is a copy of a file under examples/,
// named in the block's first line. Those files are compiled by `pnpm
// typecheck`, so an example in the README cannot drift into something that
// no longer compiles.
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const blocks = [...readme.matchAll(/```ts\n([\s\S]*?)```/g)].map((match) => match[1] ?? '');

describe('README examples', () => {
  it('include at least one', () => {
    expect(blocks.length).toBeGreaterThan(0);
  });

  it.each(blocks)('is a copy of a compiled file: %#', (block) => {
    const file = /^\/\/ (examples\/[\w.-]+\.ts)\n/.exec(block)?.[1];
    expect(file, 'the block starts with a comment naming its file').toBeDefined();
    expect(block).toBe(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
  });
});
