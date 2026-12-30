// LoboBase simulado y servidor del IDE sobre una carpeta temporal, con el `glasnost` de verdad.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = (path) => fileURLToPath(new URL(path, import.meta.url));
export const GLASNOST_ROOT = process.env.GLASNOST_ROOT || root('../../GlasnostFWK');
export const BLUEPIXEL_WEB = process.env.BLUEPIXEL_WEB || root('../../BluePixel/web');

const b64 = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
export const tokenOf = (id) => `${b64({ alg: 'none' })}.${b64({ id, type: 'auth', collectionId: 'users', exp: 4102444800 })}.x`;

/** Imita de PocketBase lo que usa el IDE, con las reglas de pb/colecciones.json (cada uno ve solo lo suyo). */
export async function fakeLoboBase() {
  const users = new Map(['ana', 'berto'].map((id) => [tokenOf(id), { id, email: `${id}@example.com`, name: id }]));
  const tables = { projects: [], preferences: [] };
  let state;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, data) => res.writeHead(status, {
      'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*',
    }).end(JSON.stringify(data));
    if (req.method === 'OPTIONS') return send(200, {});
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = text ? JSON.parse(text) : {};
    const user = users.get(req.headers.authorization);
    const session = (token) => ({ token, record: { ...users.get(token), collectionName: 'users' } });

    if (url.pathname === '/authorize') {
      return res.writeHead(302, { location: `${url.searchParams.get('redirect_uri')}?code=ok&state=${state}` }).end();
    }
    const [, , , table, action, id] = url.pathname.split('/');
    if (table === 'users') {
      if (action === 'auth-methods') {
        state = randomUUID();
        const provider = { name: 'oidc', state, codeVerifier: 'v', authURL: `http://${req.headers.host}/authorize?redirect_uri=` };
        return send(200, { oauth2: { enabled: true, providers: [provider] } });
      }
      if (action === 'auth-with-oauth2') return send(200, session(tokenOf('ana')));
      if (action === 'auth-refresh') return user ? send(200, session(req.headers.authorization)) : send(401, {});
    }
    const rows = tables[table];
    if (!rows || action !== 'records') return send(404, {});
    if (req.method === 'GET') {
      const folder = /^folder='(\w+)'$/.exec(url.searchParams.get('filter'))?.[1];
      return send(200, { page: 1, items: rows.filter((row) => row.owner === user?.id && (!folder || row.folder === folder)) });
    }
    if (req.method === 'DELETE') {
      const at = rows.findIndex((row) => row.id === id && row.owner === user?.id);
      return at < 0 ? send(404, {}) : (rows.splice(at, 1), res.writeHead(204).end());
    }
    if (req.method === 'PATCH') return send(200, Object.assign(rows.find((row) => row.id === id), body));
    if (body.owner !== user?.id || rows.some((row) => (table === 'projects' ? row.folder === body.folder : row.owner === body.owner))) return send(400, {});
    rows.push({ id: randomUUID(), ...body });
    return send(200, rows.at(-1));
  });
  return { url: await listen(server), close: () => close(server) };
}

export async function listen(server) {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return `http://127.0.0.1:${server.address().port}`;
}

export function close(server) {
  server.close();
  server.closeAllConnections();
}

export async function tempProjects() {
  const dir = await mkdtemp(join(tmpdir(), 'cpc-ide-'));
  return {
    dir,
    remove: () => rm(dir, { recursive: true, force: true }).catch(() => {})   // con Docker los ficheros son de otro usuario
  };
}
