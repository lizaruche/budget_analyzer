import { createServer } from 'node:https';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const root = join(process.cwd(), 'dist');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.crt': 'application/x-x509-ca-cert',
};

const server = createServer({
  key: readFileSync('.local/certs/server.key'),
  cert: readFileSync('.local/certs/server.crt'),
}, (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url ?? '/', 'https://localhost').pathname);
  const candidate = normalize(join(root, pathname));
  if (!candidate.startsWith(root)) {
    response.writeHead(400).end();
    return;
  }
  const path = existsSync(candidate) && statSync(candidate).isFile() ? candidate : join(root, 'index.html');
  const noCache = path.endsWith('index.html') || path.endsWith('sw.js');
  response.writeHead(200, {
    'Content-Type': types[extname(path)] ?? 'application/octet-stream',
    'Cache-Control': noCache ? 'no-cache' : 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(readFileSync(path));
});

server.listen(9443, '0.0.0.0', () => {
  console.log('HTTPS preview: https://192.168.1.7:9443');
});
