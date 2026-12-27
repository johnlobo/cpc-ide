import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const INDEX = new URL('../public/index.html', import.meta.url);

export function createApp() {
  return createServer(async (req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/healthz') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    } else if (path === '/') {
      const html = await readFile(INDEX);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }).end(html);
    } else {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('404');
    }
  });
}
