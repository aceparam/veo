// Reads the container images a repository builds on, and says which of them
// are not pinned. Used by scripts/image-pinning.test.mjs.
//
// An image named by a tag (`node:22`, `caddy:2-alpine`) is whatever that tag
// points at on the day of the build. A digest (`@sha256:...`) names one exact
// image for ever, so a build today and a build next month start from the same
// bytes, and an update is a change somebody made and reviewed (design
// decision 7).

/** `name[:tag]@sha256:<64 hex digits>`, the only form that names one exact image. */
const DIGEST = /@sha256:[0-9a-f]{64}$/;

/** Files that define an image, by name. */
export const isImageDefinition = (file) =>
  /(^|\/)(Dockerfile|Containerfile)(\.[^/]+)?$|\.(Dockerfile|Containerfile)$/i.test(file);

/** Files that arrange containers, by name. */
export const isComposeFile = (file) =>
  /(^|\/)(docker-)?compose(\.[^/]+)?\.ya?ml$/i.test(file);

/** Joins lines that end in a backslash, and drops comments and empty lines. */
function instructionsOf(dockerfile) {
  const instructions = [];
  let pending = '';
  let startedAt = 0;
  dockerfile.split('\n').forEach((raw, index) => {
    const line = raw.trim();
    if (pending === '' && (line === '' || line.startsWith('#'))) return;
    if (pending === '') startedAt = index + 1;
    if (line.startsWith('#')) return;
    if (line.endsWith('\\')) {
      pending += `${line.slice(0, -1)} `;
      return;
    }
    instructions.push({ line: startedAt, text: pending + line });
    pending = '';
  });
  if (pending !== '') instructions.push({ line: startedAt, text: pending });
  return instructions;
}

/**
 * Every image an image definition takes something from: each `FROM`, each
 * `COPY --from=` or `RUN --mount=...from=` that names an image and not an
 * earlier stage, and the `# syntax=` line, which is an image too.
 */
export function imagesInDefinition(dockerfile) {
  const images = [];
  const stages = new Set();

  const syntax = /^#\s*syntax\s*=\s*(\S+)/im.exec(dockerfile);
  if (syntax) images.push({ line: 1, reference: syntax[1], use: 'syntax' });

  for (const { line, text } of instructionsOf(dockerfile)) {
    const from = /^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(text);
    if (from) {
      const [, reference, stage] = from;
      // `FROM earlier-stage` builds on a stage of this file, and `scratch` is
      // the empty image: neither comes from a registry.
      if (!stages.has(reference.toLowerCase()) && reference !== 'scratch') {
        images.push({ line, reference, use: 'FROM' });
      }
      if (stage) stages.add(stage.toLowerCase());
      continue;
    }
    for (const [, source] of text.matchAll(/(?:--from=|[,\s]from=)([^\s,]+)/gi)) {
      // A number is the position of an earlier stage.
      if (stages.has(source.toLowerCase()) || /^\d+$/.test(source)) continue;
      images.push({ line, reference: source, use: 'from=' });
    }
  }
  return images;
}

/** Every `image:` in a compose file. */
export function imagesInCompose(compose) {
  const images = [];
  compose.split('\n').forEach((raw, index) => {
    const found = /^\s*(?:-\s*)?image\s*:\s*(.*)$/.exec(raw);
    if (!found) return;
    const reference = found[1]
      .replace(/\s+#.*$/, '')
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2');
    images.push({ line: index + 1, reference, use: 'image:' });
  });
  return images;
}

/**
 * `name@${VARIABLE}`: an image of our own, whose digest is handed over when
 * it is deployed. Only a digest may follow the `@`, so the image still cannot
 * be named by a tag; the name itself must be written out.
 */
const DIGEST_GIVEN_LATER = /^[^$@\s]+@\$\{[A-Z][A-Z0-9_]*(:\?[^}]*)?\}$/;

/**
 * Whether a reference names one exact image. In a compose file it may also
 * leave the digest, and only the digest, to a variable that must be set.
 */
export function isPinned(reference, { digestMayBeGivenLater = false } = {}) {
  if (digestMayBeGivenLater && DIGEST_GIVEN_LATER.test(reference)) return true;
  // Any other reference with a variable in it is whatever the variable says
  // on the day.
  return DIGEST.test(reference) && !/[${}]/.test(reference);
}

/** The Node version an image reference asks for, or `null` if it is not a Node image. */
export function nodeVersionOf(reference) {
  const found = /^(?:(?:docker\.io\/)?library\/)?node(?::([^@]+))?(?:@.*)?$/.exec(reference);
  if (!found) return null;
  // `22.23.5-trixie-slim` asks for 22.23.5; `22` and `lts` ask for no exact version.
  return /^(\d+\.\d+\.\d+)(?:-|$)/.exec(found[1] ?? '')?.[1] ?? '';
}

/**
 * What is wrong with the images of one file, as sentences. Empty when every
 * image is pinned by digest and every Node image is the given version.
 */
export function problemsIn({ file, text, nodeVersion }) {
  const images = isComposeFile(file) ? imagesInCompose(text) : imagesInDefinition(text);
  const problems = [];
  for (const { line, reference, use } of images) {
    const where = `${file}:${line}`;
    if (!isPinned(reference, { digestMayBeGivenLater: isComposeFile(file) })) {
      problems.push(
        `${where} (${use}) names "${reference}" without a digest. Write it as name:tag@sha256:..., so that every build starts from the same image.`,
      );
    }
    const asked = nodeVersionOf(reference);
    if (asked !== null && asked !== nodeVersion) {
      problems.push(
        `${where} (${use}) uses Node ${asked === '' ? 'without an exact version' : asked}, but .node-version says ${nodeVersion}. The image must run the version everything is tested on.`,
      );
    }
  }
  return problems;
}
