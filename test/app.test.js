import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createApp } from '../server/app.js';
import { BLUEPIXEL_WEB, GLASNOST_ROOT, close, fakeLoboBase, listen, tempProjects, tokenOf } from './entorno.js';

const TILES = 'image?file=src/tiles.png';
const LEVEL = 'map?file=src/level.tmx';
let lobobase, projects, web, server, base;

before(async () => {
  [lobobase, projects, web] = await Promise.all([fakeLoboBase(), tempProjects(), tempProjects()]);
  await writeFile(join(web.dir, 'index.html'), '<title>CPC-IDE</title>');
  server = createApp({ pbUrl: lobobase.url, projectsDir: projects.dir, glasnostRoot: GLASNOST_ROOT, bluepixelDir: BLUEPIXEL_WEB, webDir: web.dir });
  base = await listen(server);
  const made = await stream('POST', 'projects', { folder: 'juego', title: 'JUEGO', template: 'ecs-welcome' });
  assert.equal(made.code, 0, made.log);
});
after(async () => {
  close(server);
  lobobase.close();
  await Promise.all([projects.remove(), web.remove()]);
});

const call = (method, path, body, user = 'ana') => fetch(`${base}/api/${path}`, {
  method, headers: user ? { authorization: tokenOf(user) } : {}, body: body && JSON.stringify(body),
});
const status = async (...args) => (await call(...args)).status;
const get = async (path) => (await call('GET', path)).json();
async function stream(...args) {
  const res = await call(...args);
  assert.equal(res.status, 200, await res.clone().text());
  const lines = (await res.text()).trim().split('\n').map((line) => JSON.parse(line));
  return { ...lines.at(-1), log: lines.map((line) => line.log ?? '').join('') };
}
const path = (...parts) => join(projects.dir, 'juego', ...parts);

/** Huella de todos los ficheros del proyecto salvo git y la compilación. */
async function snapshot() {
  const files = (await readdir(path(), { recursive: true, withFileTypes: true }))
    .filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(path().length + 1))
    .filter((f) => !/^(\.git|build)\//.test(f));
  return new Map(await Promise.all(files.map(async (f) => [f, createHash('sha256').update(await readFile(path(f))).digest('hex')])));
}
async function changed(work) {
  const old = await snapshot();
  await work();
  return [...await snapshot()].filter(([file, hash]) => old.get(file) !== hash).map(([file]) => file).sort();
}

test('sirve la portada, el emulador y healthz, y nada fuera de sus carpetas', async () => {
  assert.match(await (await fetch(base + '/')).text(), /CPC-IDE/);
  assert.equal((await fetch(base + '/bluepixel/index.html')).status, 200);
  assert.equal(await (await fetch(base + '/healthz')).text(), 'ok');
  for (const bad of ['/nada', '/..%2f..%2fetc%2fpasswd', '/bluepixel/..%2f..%2fREADME.md', '/run/x/game.dsk']) {
    assert.equal((await fetch(base + bad)).status, 404, bad);
  }
});

test('sin sesión válida, ninguna ruta de la API responde', async () => {
  const routes = [
    ['GET', 'projects'], ['POST', 'projects', {}], ['GET', 'projects/juego'], ['PUT', 'projects/juego/config', {}], ['POST', 'projects/juego/build'],
    ['GET', `projects/juego/${TILES}`], ['PUT', `projects/juego/${TILES}`, {}], ['GET', `projects/juego/${LEVEL}`], ['PUT', `projects/juego/${LEVEL}`, {}],
    ['GET', 'projects/juego/code?file=main.s'], ['PUT', 'projects/juego/code?file=main.s', {}], ['POST', 'projects/juego/restore', {}], ['DELETE', 'projects/juego'], ['GET', 'otra'],
  ];
  for (const [method, route, body] of routes) {
    assert.equal(await status(method, route, body, null), 401, `${method} ${route} sin sesión`);
    assert.equal(await status(method, route, body, 'intruso'), 401, `${method} ${route} con sesión falsa`);
  }
});

test('el proyecto de otra persona no se puede abrir ni compilar', async () => {
  assert.equal(await status('GET', 'projects/juego', null, 'berto'), 403);
  assert.equal(await status('POST', 'projects/juego/build', null, 'berto'), 403);
  assert.deepEqual((await (await call('GET', 'projects', null, 'berto')).json()).map((p) => p.mine), [false]);
});

test('rechaza nombres, plantillas y ficheros que no tocan', async () => {
  const make = (data) => status('POST', 'projects', { folder: 'otro', title: 'X', template: 'minimal', ...data });
  assert.equal(await make({ folder: '../otro' }), 400);
  assert.equal(await make({ folder: '--help' }), 400);
  assert.equal(await make({ folder: 'mi_juego' }), 400);
  assert.equal(await make({ template: 'rara' }), 400);
  assert.equal(await make({ title: ' ' }), 400);
  assert.equal(await make({ folder: 'juego' }), 409);
  assert.equal(await status('GET', 'projects/..%2fjuego'), 404);
  assert.equal(await status('GET', 'projects/nada'), 404);
  assert.equal(await status('GET', 'projects/juego/image?file=../../../etc/passwd'), 404);
  assert.equal(await status('GET', 'projects/juego/code?file=../juego/main.s'), 404);
  assert.equal(await status('GET', 'projects/juego/code?file=.git/config'), 404);
});

test('abre la plantilla con sus imágenes, su mapa y su código', async () => {
  const project = await get('projects/juego');
  assert.equal(project.title, 'JUEGO');
  assert.deepEqual(project.images.map((i) => [i.source, i.width, i.height]), [['src/sprites.png', 16, 8], ['src/tiles.png', 16, 16]]);
  assert.deepEqual(project.maps, [{ source: 'src/level.tmx', layer: 'background', width: 20, height: 6, tileW: 8, tileH: 8 }]);
  assert.ok(project.code.includes('main.s'));
  assert.match((await get('projects/juego/code?file=main.s')).text, /\.module/);
  const tiles = await get(`projects/juego/${TILES}`);
  assert.equal(tiles.palette.length, 16);
  assert.equal(tiles.pixels.length, 16 * 16);
});

test('guardar el título solo toca lo que genera glasnost', async () => {
  const files = await changed(async () => assert.equal(await status('PUT', 'projects/juego/config', { title: 'OTRO' }), 200));
  assert.deepEqual(files, ['generated/project.inc', 'glasnost.project.json']);
  assert.equal((await get('projects/juego')).title, 'OTRO');
});

test('guardar el mapa solo cambia las celdas editadas', async () => {
  const { cells } = await get(`projects/juego/${LEVEL}`);
  assert.deepEqual(await changed(() => call('PUT', `projects/juego/${LEVEL}`, { cells })), []);
  const old = await readFile(path('assets/src/level.tmx'), 'utf8');
  cells[0] = cells[0] === 3 ? 4 : 3;
  assert.deepEqual(await changed(() => call('PUT', `projects/juego/${LEVEL}`, { cells })), ['assets/src/level.tmx']);
  const text = await readFile(path('assets/src/level.tmx'), 'utf8');
  assert.equal(text.split('\n').filter((line, i) => line !== old.split('\n')[i]).length, 1);
  assert.deepEqual((await get(`projects/juego/${LEVEL}`)).cells, cells);
  assert.equal(await status('PUT', `projects/juego/${LEVEL}`, { cells: cells.map(() => 99) }), 400);
  assert.equal(await status('PUT', `projects/juego/${LEVEL}`, { cells: [1] }), 400);
});

test('un tile cambiado llega al juego compilado, y solo ese', async () => {
  const image = await get(`projects/juego/${TILES}`);
  const blocks = async () => (await readFile(path('assets/generated/assets.s'), 'utf8')).split(/^(?=game_\w+::)/m);
  const first = await stream('POST', 'projects/juego/build');
  assert.equal(first.code, 0, first.log);
  const old = await blocks();

  image.pixels[8 * 16 + 8] = 9;   // primer píxel del tile 3, game_tile_platform
  const files = await changed(() => call('PUT', `projects/juego/${TILES}`, { pixels: image.pixels }));
  assert.deepEqual(files, ['assets/src/tiles.png']);
  assert.deepEqual((await get(`projects/juego/${TILES}`)).pixels, image.pixels);

  const result = await stream('POST', 'projects/juego/build');
  assert.equal(result.code, 0, result.log);
  assert.deepEqual((await blocks()).filter((block, i) => block !== old[i]).map((block) => block.split('::')[0]), ['game_tile_platform']);
  const disk = await fetch(base + result.disk);
  assert.match(Buffer.from(await disk.arrayBuffer()).toString('latin1', 0, 8), /^(EXTENDED|MV - CPC)/);
  assert.equal((await fetch(base + result.sym)).status, 200);
  assert.equal(result.command, 'run"JUEGO');
  assert.equal(await status('PUT', `projects/juego/${TILES}`, { pixels: [0] }), 400);
  assert.equal(await status('PUT', `projects/juego/${TILES}`, { pixels: image.pixels.map(() => 16) }), 400);
});

test('el código propio se edita; lo generado y lo de fuera, no', async () => {
  const main = 'projects/juego/code?file=main.s';
  const { text } = await get(main);
  assert.deepEqual(await changed(() => call('PUT', main, { text: `; ñ\n${text}` })), ['main.s']);
  assert.equal(await readFile(path('main.s'), 'utf8'), `; ñ\n${text}`);
  assert.equal(await status('PUT', main, {}), 400);
  assert.deepEqual(await changed(async () => {
    for (const file of ['generated/project.inc', 'glasnost.project.json', 'glasnost.manifest.json']) {
      assert.equal(await status('PUT', `projects/juego/code?file=${file}`, { text: 'x' }), 403, file);
    }
    for (const file of ['.git/config', '../juego/main.s', 'nuevo.s', 'assets/assets.json']) {
      assert.equal(await status('PUT', `projects/juego/code?file=${file}`, { text: 'x' }), 404, file);
    }
    assert.equal(await status('PUT', main, { text: 'x' }, 'berto'), 403);
  }), []);
  await writeFile(path('README.md'), Buffer.from([0x61, 0xf1, 0x0a]));   // «añ» en Latin-1
  assert.equal(await status('PUT', 'projects/juego/code?file=README.md', { text: 'x' }), 422);
});

test('restaurar devuelve cada fichero a como estaba al crear el proyecto, sin tocar los demás', async () => {
  const restore = (kind, file, user) => status('POST', 'projects/juego/restore', { kind, file }, user);
  const git = async (file) => (await promisify(execFile)('git', ['-C', path(), 'show', `HEAD:${file}`], { encoding: 'buffer' })).stdout;
  for (const [kind, file, onDisk] of [
    ['code', 'main.s', 'main.s'], ['map', 'src/level.tmx', 'assets/src/level.tmx'], ['image', 'src/tiles.png', 'assets/src/tiles.png'],
  ]) {
    assert.deepEqual(await changed(async () => assert.equal(await restore(kind, file), 200)), [onDisk]);
    assert.deepEqual(await readFile(path(onDisk)), await git(onDisk));
  }
  assert.equal(await restore('code', 'generated/project.inc'), 403);
  assert.equal(await restore('code', '../juego/main.s'), 404);
  assert.equal(await restore('otro', 'main.s'), 400);
  assert.equal(await restore('code', 'main.s', 'berto'), 403);
  await cp(path(), join(projects.dir, 'singit'), { recursive: true, filter: (from) => !from.endsWith('/.git') });
  assert.equal(await status('POST', 'projects/singit/restore', { kind: 'code', file: 'main.s' }), 404);
});

test('solo su dueño borra un proyecto; el nombre queda libre y los demás no se tocan', async () => {
  const names = async () => (await readdir(projects.dir)).sort();
  const make = () => stream('POST', 'projects', { folder: 'sobra', title: 'SOBRA', template: 'minimal' });
  const old = await names();
  assert.equal((await make()).code, 0);
  assert.equal(await status('DELETE', 'projects/sobra', null, 'berto'), 403);
  await cp(path(), join(projects.dir, 'sindueno'), { recursive: true });
  assert.equal(await status('DELETE', 'projects/sindueno'), 403);
  assert.equal(await status('DELETE', 'projects/..%2fjuego'), 404);
  assert.deepEqual(await names(), [...old, 'sindueno', 'sobra'].sort());
  assert.equal(await status('DELETE', 'projects/sobra'), 200);
  assert.deepEqual(await names(), [...old, 'sindueno'].sort());
  assert.equal(await status('DELETE', 'projects/sobra'), 404);
  assert.equal((await make()).code, 0);
});

test('un enlace hacia fuera del proyecto no se sigue', async () => {
  await cp(path(), join(projects.dir, 'enlace'), { recursive: true });
  const config = JSON.parse(await readFile(path('assets/assets.json'), 'utf8'));
  config.images[0].source = 'src/fuera.png';
  await writeFile(join(projects.dir, 'enlace/assets/assets.json'), JSON.stringify(config));
  await symlink('/etc/passwd', join(projects.dir, 'enlace/assets/src/fuera.png'));
  assert.equal(await status('GET', 'projects/enlace/image?file=src/fuera.png'), 403);
});

test('si la compilación falla se ve el error y no hay disco', async () => {
  await cp(path(), join(projects.dir, 'roto'), { recursive: true });
  await writeFile(join(projects.dir, 'roto/main.s'), '  instruccion_inventada\n');
  const result = await stream('POST', 'projects/roto/build');
  assert.notEqual(result.code, 0);
  assert.ok(result.log.length > 0);
  assert.equal(result.disk, undefined);
});
