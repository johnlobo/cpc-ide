import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';

const server = createApp();
let base;
before(async () => {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); });

test('la portada responde con HTML', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /CPC-IDE/);
});

test('healthz responde ok', async () => {
  const res = await fetch(base + '/healthz');
  assert.equal(await res.text(), 'ok');
});

test('una ruta desconocida da 404', async () => {
  assert.equal((await fetch(base + '/nada')).status, 404);
});
