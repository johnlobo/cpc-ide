import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { HttpError } from './errors.js';
import { glasnost } from './glasnost.js';
import { createLoboBase } from './lobobase.js';
import { FOLDER, createProjects } from './projects.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};
const NEW_FOLDER = /^[a-z][a-z0-9]{0,23}$/;   // sin `_`: AMSDOS no lo admite en RUN" ("Bad command")
const TEMPLATES = ['ecs-welcome', 'minimal'];
const MAX_BODY = 8 * 1024 * 1024;
const MAX_RUNS = 20;

export function createApp({ pbUrl, projectsDir, glasnostRoot, bluepixelDir, webDir }) {
  const projects = createProjects(projectsDir);
  const lobobase = createLoboBase(pbUrl);
  const runs = new Map();   // compilaciones listas para el emulador: id imposible de adivinar -> ficheros

  function publishRun(files) {
    const id = randomUUID();
    runs.set(id, files);
    if (runs.size > MAX_RUNS) runs.delete(runs.keys().next().value);
    return id;
  }

  async function build(folder, onText) {
    const { name, amsdos_name: amsdos } = await projects.manifest(folder);
    const dir = projects.dirOf(folder);
    const code = await glasnost(glasnostRoot, ['build', '--project', dir], onText);
    if (code !== 0) return { code };
    const [dsk, noi] = await Promise.all([
      readFile(join(dir, 'build', `${name}.dsk`)), readFile(join(dir, 'build', 'obj', `${name}.noi`)),
    ]);
    const id = publishRun({ 'game.dsk': dsk, 'game.noi': noi });
    return { code, disk: `/run/${id}/game.dsk`, sym: `/run/${id}/game.noi`, command: `run"${amsdos}` };
  }

  async function create(user, token, { folder, title, template }, onText) {
    if (!NEW_FOLDER.test(folder ?? '')) throw new HttpError(400, 'Nombre no válido: minúsculas y números, empezando por letra (máximo 24)');
    if (!TEMPLATES.includes(template)) throw new HttpError(400, 'Plantilla no válida');
    if (typeof title !== 'string' || !title.trim()) throw new HttpError(400, 'Falta el título');
    if (await access(projects.dirOf(folder)).then(() => true, () => false)) throw new HttpError(409, 'Ya existe un proyecto con ese nombre');
    await lobobase.claim(user, token, folder, { title: title.slice(0, 40), template });
    return { code: await glasnost(glasnostRoot, ['new', folder, `--title=${title}`, `--template=${template}`, `--dir=${projectsDir}`], onText) };
  }

  async function configure(folder, { title, extendedMemory }) {
    const args = ['config', '--project', projects.dirOf(folder)];
    if (typeof title === 'string') args.push(`--title=${title}`);
    if (typeof extendedMemory === 'boolean') args.push(extendedMemory ? '--extended-memory' : '--no-extended-memory');
    let log = '';
    if (await glasnost(glasnostRoot, args, (text) => { log += text; }) !== 0) throw new HttpError(400, log.trim());
    return projects.open(folder);
  }

  async function api(req, res, url) {
    if (url.pathname === '/api/config') return json(res, { pbUrl });
    const token = (req.headers.authorization ?? '').replace(/^bearer /i, '');
    const user = await lobobase.user(token);
    const route = `${req.method} ${url.pathname.split('/')[4] ?? ''}`.trim();

    if (url.pathname === '/api/projects') {
      if (route === 'GET') {
        const mine = await lobobase.myFolders(token);
        return json(res, (await projects.list()).map((p) => ({ ...p, mine: mine.has(p.folder) })));
      }
      if (route === 'POST') {
        const body = await readBody(req);
        return stream(res, (onText) => create(user, token, body, onText));
      }
    }

    const folder = url.pathname.split('/')[3] ?? '';
    if (!url.pathname.startsWith('/api/projects/') || !FOLDER.test(folder)) throw new HttpError(404, 'No existe');
    await projects.manifest(folder);
    if (route === 'DELETE') {   // sin `claim`: no se borra un proyecto que no era de nadie
      if (!(await lobobase.myFolders(token)).has(folder)) throw new HttpError(403, 'Este proyecto no es tuyo');
      await projects.remove(folder);
      await lobobase.release(user, token, folder);
      return json(res, { ok: true });
    }
    await lobobase.claim(user, token, folder);
    const file = url.searchParams.get('file') ?? '';
    switch (route) {
      case 'GET': return json(res, await projects.open(folder));
      case 'PUT config': return json(res, await configure(folder, await readBody(req)));
      case 'POST build': return stream(res, (onText) => build(folder, onText));
      case 'GET image': return json(res, await projects.readImage(folder, file));
      case 'PUT image': await projects.writeImage(folder, file, (await readBody(req)).pixels); return json(res, { ok: true });
      case 'GET map': return json(res, await projects.readMap(folder, file));
      case 'PUT map': await projects.writeMap(folder, file, (await readBody(req)).cells); return json(res, { ok: true });
      case 'GET code': return json(res, { text: await projects.readCode(folder, file) });
      case 'PUT code': await projects.writeCode(folder, file, (await readBody(req)).text); return json(res, { ok: true });
      case 'POST restore': {
        const body = await readBody(req);
        await projects.restore(folder, body.kind, body.file);
        return json(res, { ok: true });
      }
      default: throw new HttpError(404, 'No existe');
    }
  }

  return createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('content-security-policy', "frame-ancestors 'self'");
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/healthz') return res.end('ok');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Método no permitido');
      const [, area, id, name] = url.pathname.split('/');
      if (area === 'run') {
        const file = runs.get(id)?.[name];
        if (!file) throw new HttpError(404, 'No existe');
        return res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' }).end(file);
      }
      if (area === 'bluepixel') return await serve(res, bluepixelDir, url.pathname.slice('/bluepixel'.length));
      return await serve(res, webDir, url.pathname);
    } catch (error) {
      if (!error.status) console.error(error);
      if (res.headersSent) return res.destroy();
      res.statusCode = error.status ?? 500;
      json(res, { error: error.status ? error.message : 'Error interno' });
    }
  });
}

function json(res, data) {
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(data));
}

/** Una línea JSON por trozo de salida ({ log }) y una última con el resultado ({ done, … }). */
async function stream(res, work) {
  let started = false;
  const send = (data) => {
    if (!started) res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    started = true;
    res.write(JSON.stringify(data) + '\n');
  };
  const result = await work((log) => send({ log }));
  send({ done: true, ...result });
  res.end();
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Petición demasiado grande');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object') return body;
  } catch { /* se responde abajo */ }
  throw new HttpError(400, 'JSON no válido');
}

async function serve(res, root, pathname) {
  let path;
  try { path = decodeURIComponent(pathname); } catch { throw new HttpError(400, 'Ruta no válida'); }
  const file = resolve(root, '.' + (path.endsWith('/') || !path ? '/index.html' : path));
  if (!file.startsWith(resolve(root) + sep) || path.includes('\0')) throw new HttpError(404, 'No existe');
  const data = await readFile(file).catch(() => { throw new HttpError(404, 'No existe'); });
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  }).end(data);
}
