// A stand-in for the API, for deploy/test/images.test.mjs only. It answers
// every request with a description of the request as it arrived, so the test
// can see exactly what the web server passed on.
//
//   /v1/missing   answers 404, as the API does for an address that is no route
//   ?own=1        also sends the headers the web server sets itself
//
// It is never part of an image: the test mounts this one file into a
// container of the API image and runs it there with Node.
import { createServer } from 'node:http';

const server = createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    const url = new URL(request.url ?? '/', 'http://api');
    response.writeHead(url.pathname === '/v1/missing' ? 404 : 200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...(url.searchParams.has('own')
        ? { 'X-Content-Type-Options': 'nosniff', 'Strict-Transport-Security': 'max-age=1' }
        : {}),
    });
    response.end(
      JSON.stringify({
        stub: true,
        method: request.method,
        url: request.url,
        // Each header as it arrived, repeats included: [name, value, name, value, ...].
        rawHeaders: request.rawHeaders,
        body,
      }),
    );
  });
});

server.listen(3001, '0.0.0.0', () => console.log('The stub API is listening.'));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));
