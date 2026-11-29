// Serves the static export in out/ the way a static file host does: under an
// optional path prefix, with out/404.html and status 404 for anything that is
// not a file. Used by the preview tests; it is not how the site is hosted.
//
//   node scripts/serve-export.ts <port> [base path]
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const port = Number(process.argv[2]);
const basePath = process.argv[3] ?? '';
if (!Number.isInteger(port) || port <= 0) {
  throw new Error('Usage: node scripts/serve-export.ts <port> [base path]');
}

const root = path.join(import.meta.dirname, '../out');
if (!existsSync(path.join(root, 'index.html'))) {
  throw new Error('There is no static export in out/. Run "pnpm run build:preview" first.');
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/** The file a request path maps to, or undefined when there is none. */
function fileFor(requestPath: string): string | undefined {
  if (requestPath !== basePath && !requestPath.startsWith(`${basePath}/`)) {
    return undefined;
  }
  const relative = decodeURIComponent(requestPath.slice(basePath.length));
  const target = path.join(root, relative);
  // Never serve anything outside out/.
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    return undefined;
  }
  const candidates = [target, `${target}.html`, path.join(target, 'index.html')];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

const server = createServer((request, response) => {
  const requestPath = new URL(request.url ?? '/', 'http://localhost').pathname;
  const file = fileFor(requestPath);
  const served = file ?? path.join(root, '404.html');
  response.writeHead(file === undefined ? 404 : 200, {
    'content-type': contentTypes[path.extname(served)] ?? 'application/octet-stream',
  });
  createReadStream(served).pipe(response);
});

server.listen(port, () => {
  console.log(`Serving out/ at http://localhost:${port}${basePath}/`);
});
