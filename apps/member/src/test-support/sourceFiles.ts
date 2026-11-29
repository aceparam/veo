import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const SOURCE_ROOT = path.resolve(__dirname, '..');

/** Every file of the app itself: everything under `src` except tests and their helpers. */
export function appSourceFiles(): { readonly name: string; readonly text: string }[] {
  return readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .filter((name) => !/(^|[\\/])(__tests__|test-support)[\\/]/.test(name))
    .map((name) => ({
      name: name.split(path.sep).join('/'),
      text: readFileSync(path.join(SOURCE_ROOT, name), 'utf8'),
    }));
}
