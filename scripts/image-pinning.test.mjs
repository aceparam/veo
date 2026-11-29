// Tests that every container image this repository builds on is pinned by
// digest, and that the Node image is the version in .node-version (task 3.7
// of deploy-invite-only-pilot), run by `pnpm test`.
//
// The first group checks the real files. The second proves the check itself:
// that it fails for a tag without a digest, and for the other ways an image
// can be left to change by itself.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  imagesInCompose,
  imagesInDefinition,
  isComposeFile,
  isImageDefinition,
  isPinned,
  nodeVersionOf,
  problemsIn,
} from './lib/image-pinning.mjs';
import { baseImages } from './licence-policy.mjs';

const root = path.join(import.meta.dirname, '..');
const nodeVersion = readFileSync(path.join(root, '.node-version'), 'utf8').trim();

/** Every file git knows or would add, so a new image definition is found without listing it. */
const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  },
)
  .split('\0')
  .filter(Boolean);
const read = (file) => readFileSync(path.join(root, file), 'utf8');

// A made-up digest of the right form.
const digest = `sha256:${'0123456789abcdef'.repeat(4)}`;

describe('the images this repository builds on', () => {
  const definitions = files.filter(isImageDefinition);
  const composeFiles = files.filter(isComposeFile);

  it('finds the two image definitions', () => {
    // If this fails because a file moved, the check below would otherwise
    // pass without having looked at anything.
    for (const expected of ['deploy/api.Dockerfile', 'deploy/web.Dockerfile']) {
      assert.ok(definitions.includes(expected), `${expected} was not found`);
    }
  });

  it('pins every image by digest, and uses the Node version in .node-version', () => {
    assert.match(nodeVersion, /^\d+\.\d+\.\d+$/, '.node-version must hold one exact version');
    const problems = [...definitions, ...composeFiles].flatMap((file) =>
      problemsIn({ file, text: read(file), nodeVersion }),
    );
    assert.deepEqual(problems, []);
  });

  it('are each noted in the licence policy, for a lawyer to confirm', () => {
    // The name of an image without its registry, tag and digest: "node", "caddy".
    const names = new Set(
      definitions.flatMap((file) =>
        imagesInDefinition(read(file)).map(({ reference }) =>
          reference.replace(/[:@].*$/, '').replace(/^(docker\.io\/)?(library\/)?/, ''),
        ),
      ),
    );
    assert.ok(names.size > 0);
    for (const name of names) {
      assert.ok(
        baseImages.some(({ image }) => image.startsWith(`${name} `)),
        `scripts/licence-policy.mjs has no note for the base image "${name}"`,
      );
    }
    for (const note of baseImages) {
      assert.match(note.confirmation, /lawyer/i);
    }
  });

  it('builds the API on Node, in both of its stages', () => {
    const nodeImages = imagesInDefinition(read('deploy/api.Dockerfile')).filter(
      ({ reference }) => nodeVersionOf(reference) !== null,
    );
    assert.equal(nodeImages.length, 2);
    assert.equal(new Set(nodeImages.map(({ reference }) => reference)).size, 1);
  });
});

describe('the check itself', () => {
  const check = (file, text) => problemsIn({ file, text, nodeVersion: '22.23.5' });

  it('passes an image definition whose images are all pinned', () => {
    const text = [
      `FROM node:22.23.5-trixie-slim@${digest} AS build`,
      'RUN echo building',
      `FROM caddy:2.11.9-alpine@${digest}`,
      'COPY --from=build /out /srv',
    ].join('\n');
    assert.deepEqual(check('deploy/example.Dockerfile', text), []);
  });

  it('fails for a tag without a digest', () => {
    const problems = check('deploy/example.Dockerfile', 'FROM caddy:2.11.9-alpine\n');
    assert.equal(problems.length, 1);
    assert.match(problems[0], /deploy\/example\.Dockerfile:1 \(FROM\)/);
    assert.match(problems[0], /"caddy:2\.11\.9-alpine" without a digest/);
  });

  it('fails for an image with no tag at all, and for "latest"', () => {
    for (const reference of ['caddy', 'caddy:latest', 'ghcr.io/example/tool:1']) {
      assert.equal(check('Dockerfile', `FROM ${reference}\n`).length, 1, reference);
    }
  });

  it('fails for a digest that is not a whole sha256 digest', () => {
    assert.equal(isPinned('caddy:2@sha256:abc123'), false);
    assert.equal(isPinned(`caddy:2@${digest}`), true);
    assert.equal(isPinned(`caddy@${digest}`), true);
  });

  it('fails for an image chosen by a build argument', () => {
    const text = `ARG BASE=caddy:2@${digest}\nFROM \${BASE}\n`;
    assert.equal(check('Dockerfile', text).length, 1);
  });

  it('looks at every stage, at --platform, and at lines that continue', () => {
    const text = [
      `FROM --platform=linux/amd64 node:22.23.5@${digest} AS one`,
      'FROM \\',
      '  alpine:3.22 AS two',
      'FROM one AS three',
      'FROM scratch',
    ].join('\n');
    const problems = check('Dockerfile', text);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /Dockerfile:2 \(FROM\) names "alpine:3\.22"/);
  });

  it('looks at files copied or mounted from another image, and at the syntax line', () => {
    const text = [
      '# syntax=docker/dockerfile:1',
      `FROM node:22.23.5@${digest} AS build`,
      'COPY --from=busybox:1.37 /bin/busybox /bin/busybox',
      'RUN --mount=type=bind,from=golang:1.26,target=/go true',
      'COPY --from=build /a /b',
      'COPY --from=0 /a /c',
    ].join('\n');
    const problems = check('Dockerfile', text);
    assert.deepEqual(
      problems.map((problem) => /names "([^"]+)"/.exec(problem)?.[1]),
      ['docker/dockerfile:1', 'busybox:1.37', 'golang:1.26'],
    );
  });

  it('fails for a Node image that is not the version in .node-version', () => {
    for (const [reference, said] of [
      [
        `node:22.23.4-trixie-slim@${digest}`,
        /uses Node 22\.23\.4, but \.node-version says 22\.23\.5/,
      ],
      [`node:24.1.0@${digest}`, /uses Node 24\.1\.0/],
      [`node:22-slim@${digest}`, /without an exact version/],
      [`node@${digest}`, /without an exact version/],
      [`docker.io/library/node:22.23@${digest}`, /without an exact version/],
    ]) {
      const problems = check('Dockerfile', `FROM ${reference}\n`);
      assert.equal(problems.length, 1, reference);
      assert.match(problems[0], said);
    }
  });

  it('does not take another image for Node', () => {
    assert.equal(nodeVersionOf(`caddy:2.11.9@${digest}`), null);
    assert.equal(nodeVersionOf(`example/node-exporter:1.0.0@${digest}`), null);
    assert.equal(nodeVersionOf(`node:22.23.5@${digest}`), '22.23.5');
  });

  it('fails for an unpinned image in a compose file', () => {
    const text = [
      'services:',
      '  api:',
      `    image: "example/api:1@${digest}"`,
      '  database:',
      '    image: postgres:16.15 # for tests',
      '  web:',
      `    image: example/web@${digest}`,
      '    environment:',
      '      image: not-an-image-line-but-read-as-one',
    ].join('\n');
    assert.deepEqual(
      imagesInCompose(text).map(({ reference }) => reference),
      [
        `example/api:1@${digest}`,
        'postgres:16.15',
        `example/web@${digest}`,
        'not-an-image-line-but-read-as-one',
      ],
    );
    const problems = check('deploy/compose.yaml', text);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /deploy\/compose\.yaml:5 \(image:\) names "postgres:16\.15"/);
  });

  it('fails for an image a compose file takes from a variable', () => {
    for (const reference of ['${API_IMAGE}', 'example/api:${TAG}', '${REGISTRY}/api@${DIGEST}']) {
      const problems = check('compose.yaml', `services:\n  api:\n    image: ${reference}\n`);
      assert.equal(problems.length, 1, reference);
    }
  });

  it('lets a compose file take the digest, and only the digest, from a variable', () => {
    for (const reference of [
      'ghcr.io/example/api@${API_DIGEST}',
      'example/api@${API_DIGEST:?set it}',
    ]) {
      assert.deepEqual(check('compose.yaml', `services:\n  api:\n    image: ${reference}\n`), []);
    }
    // An image definition gets no such allowance.
    assert.equal(check('Dockerfile', 'FROM example/base@${BASE_DIGEST}\n').length, 1);
  });

  it('knows an image definition and a compose file by their names', () => {
    for (const file of [
      'Dockerfile',
      'deploy/api.Dockerfile',
      'tools/Dockerfile.test',
      'Containerfile',
    ]) {
      assert.equal(isImageDefinition(file), true, file);
    }
    for (const file of ['deploy/Caddyfile', 'docs/dockerfile-notes.md']) {
      assert.equal(isImageDefinition(file), false, file);
    }
    for (const file of [
      'compose.yaml',
      'deploy/compose.yml',
      'docker-compose.yml',
      'deploy/compose.ci.yaml',
    ]) {
      assert.equal(isComposeFile(file), true, file);
    }
    assert.equal(isComposeFile('.github/workflows/ci.yml'), false);
  });
});
