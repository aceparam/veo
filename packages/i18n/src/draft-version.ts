/**
 * Whether a version is a draft: its label begins with `draft`.
 *
 * It lives apart from `documents/versions.ts`, which re-exports it, so that
 * the member app can ask it through `@app/i18n` without carrying the
 * documents (README, "What the member app does not carry").
 */
export function isDraftVersion(version: string): boolean {
  return version.startsWith('draft');
}
