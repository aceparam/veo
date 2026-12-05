// Serves the demo built by scripts/build-demo.mjs the way GitHub Pages serves
// the preview: under <site prefix>/demo/, `name` answered by `name.html`, a
// directory by its index.html (a directory asked for without its last slash
// is sent to the address with it), and 404 for anything else. Used by the
// demo's browser tests (`pnpm test:demo`); it is not how anything is hosted.
//
//   node scripts/serve-demo.mjs <port> [site prefix]
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const port = Number(process.argv[2]);
const prefix = `${process.argv[3] ?? ''}/demo`;
if (!Number.isInteger(port) || port <= 0) {
  throw new Error('Usage: node scripts/serve-demo.mjs <port> [site prefix]');
}

const root = path.join(import.meta.dirname, '..', 'build', 'demo-pages');
if (!existsSync(path.join(root, 'index.html'))) {
  throw new Error('There is no demo in build/demo-pages. Run "pnpm run build:demo" first.');
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon',
};

const isFile = (candidate) => existsSync(candidate) && statSync(candidate).isFile();

const server = createServer((request, response) => {
  const requestPath = new URL(request.url ?? '/', 'http://localhost').pathname;
  if (requestPath !== prefix && !requestPath.startsWith(`${prefix}/`)) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  const target = path.join(root, decodeURIComponent(requestPath.slice(prefix.length)));
  // Never anything outside the demo.
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    response.writeHead(404).end();
    return;
  }
  if (!requestPath.endsWith('/') && isFile(path.join(target, 'index.html'))) {
    response.writeHead(301, { location: `${requestPath}/` }).end();
    return;
  }
  const file = [target, `${target}.html`, path.join(target, 'index.html')].find(isFile);
  if (file === undefined) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  response.writeHead(200, {
    'content-type': contentTypes[path.extname(file)] ?? 'application/octet-stream',
  });
  createReadStream(file).pipe(response);
});

server.listen(port, () => {
  console.log(`Serving the demo at http://localhost:${port}${prefix}/`);
});
