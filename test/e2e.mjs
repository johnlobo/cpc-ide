// Criterio de terminado del paso 1: crear un proyecto desde el diálogo, cambiar un tile, pulsar ▶
// y ver el cambio en el juego. Con E2E_IMAGE se prueba esa imagen Docker en vez del código local.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createApp } from '../server/app.js';
import { decodePng } from '../server/png.js';
import { BLUEPIXEL_WEB, GLASNOST_ROOT, close, fakeLoboBase, listen, tempProjects } from './entorno.js';

const INK = 10;                    // tinta sin usar en la plantilla: cian brillante
const CYAN = [0, 255, 255];
const ORANGE = [255, 128, 0];      // el suelo del juego: si se ve, el juego ha arrancado
const shots = process.env.E2E_SHOTS;   // carpeta opcional para las capturas
if (shots) await mkdir(shots, { recursive: true });

const lobobase = await fakeLoboBase();
const projects = await tempProjects();
const assets = join(projects.dir, 'mijuego/assets/src');
const app = await startApp();
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));

try {
  await page.goto(app.url);
  await installable();
  await page.getByRole('button', { name: 'Entrar' }).click();

  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('mijuego');
  await page.getByLabel('Título en pantalla').fill('MI JUEGO');
  await shot('1-nuevo');
  await page.getByRole('button', { name: 'Crear', exact: true }).click();
  await page.locator('.studio-project-name', { hasText: 'MI JUEGO' }).waitFor({ timeout: 60_000 });
  await shot('2-mapa');

  const before = await play('3-juego-original');
  assert.equal(before.cyan, 0, 'el color de la prueba ya estaba en pantalla');

  await closeGame();

  // Pinta tres filas en el tile «platform» (abajo a la derecha del tileset).
  await page.locator('.studio-tree-scroll').getByText('tiles', { exact: true }).click();
  await page.getByTitle(`Ink ${INK} = CPC`).click();
  const box = await page.locator('.sprite-editor-instance.active canvas').first().boundingBox();
  const at = (x, y) => [box.x + (x + 0.5) / 16 * box.width, box.y + (y + 0.5) / 16 * box.height];
  for (const row of [10, 11, 12]) {
    await page.mouse.move(...at(8, row));
    await page.mouse.down();
    await page.mouse.move(...at(15, row), { steps: 8 });
    await page.mouse.up();
  }
  await shot('4-tile');

  const after = await play('5-juego-cambiado');
  assert.ok(after.cyan > 200, `el tile cambiado no se ve en el juego (${after.cyan} píxeles)`);

  // Los otros dos editores: el de tiles del inspector y el del mapa.
  await closeGame();
  await page.locator('.studio-tree-scroll').getByText('level', { exact: true }).click();
  await page.getByTitle('Abrir inspector').click();
  const tiles = await page.locator('.studio-inspector img').boundingBox();
  await page.mouse.click(tiles.x + tiles.width * 0.75, tiles.y + tiles.height * 0.75);   // tile 3
  await page.getByTitle('Tinta 15', { exact: true }).click();
  const editor = page.locator('.studio-inspector canvas').last();
  await editor.click({ position: { x: 5, y: 3 } });
  await page.getByTitle('0,0 · empty', { exact: true }).click();
  await page.locator('.ide-status', { hasText: 'Guardado' }).waitFor();
  await until('el tile editado en el inspector no se guarda', async () => {
    const { width, rgba } = decodePng(await readFile(join(assets, 'tiles.png')));
    return [8, 9, 10].some((x) => [0, 1, 2, 3].map((c) => rgba[(8 * width + x) * 4 + c]).join() === '255,255,255,255');
  });
  await until('la celda pintada en el mapa no se guarda', async () => /csv">\s*4,/.test(await readFile(join(assets, 'level.tmx'), 'utf8')));
  await shot('6-mapa-editado');
  await code();
  await phone();
  await remove();
  assert.deepEqual(errors, []);
  console.log(`OK: el tile cambiado se ve en el juego (${after.cyan} píxeles cian; antes, 0)`);
} catch (error) {
  await shot('error');
  console.error(await page.locator('.ide-run pre').textContent({ timeout: 500 }).catch(() => ''), errors);
  throw error;
} finally {
  await browser.close();
  await app.stop();
  lobobase.close();
  await projects.remove();
}

/** Pulsa ▶, espera a ver el juego y mide su pantalla. */
async function play(name) {
  await page.getByTitle('Compilar y ejecutar [F9]').click();
  await page.locator('.ide-run [role=status]', { hasText: 'Compilando' }).waitFor();
  await page.locator('.ide-run [role=status]', { hasText: 'Compilado' }).waitFor({ timeout: 90_000 });
  const screen = page.frameLocator('.ide-run iframe').locator('#screen');
  const count = async (color) => {
    const { rgba } = decodePng(await screen.screenshot());
    let found = 0;
    for (let p = 0; p < rgba.length; p += 4) if (color.every((value, c) => Math.abs(value - rgba[p + c]) < 40)) found++;
    return found;
  };
  await until('el juego no arranca en el emulador', async () => await count(ORANGE) > 1000);
  await shot(name);
  return { cyan: await count(CYAN) };
}

/** El navegador acepta la app como instalable, y pide el manifiesto con la sesión (Authelia lo exige). */
async function installable() {
  const cdp = await page.context().newCDPSession(page);
  const { url, errors: problems } = await cdp.send('Page.getAppManifest');
  assert.match(url, /manifest\.webmanifest$/);
  assert.deepEqual(problems, []);
  // Las ventanas de Playwright son de incógnito, donde Chromium no instala nada.
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito'), []);
  assert.equal(await page.locator('link[rel=manifest]').getAttribute('crossorigin'), 'use-credentials');
  await cdp.detach();
}

/** Romper el código, ir del error a su línea, arreglarlo restaurando, y restaurar también el mapa. */
async function code() {
  const main = join(projects.dir, 'mijuego/main.s');
  const [original, broken] = [await readFile(main, 'utf8'), '    ldd a, #5'];
  await page.locator('.studio-tree-scroll').getByText('main.s', { exact: true }).click();
  const area = page.getByRole('textbox', { name: 'main.s' });
  await area.fill(original.replace(/\n/, `\n${broken}\n`));
  await page.getByTitle('Compilar y ejecutar [F9]').click();   // sin esperar al guardado: ▶ lo vuelca
  await page.locator('.ide-errors').getByRole('button', { name: 'main.s:2' }).click({ timeout: 90_000 });
  assert.equal(await area.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)), broken);
  await shot('7-error');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Tab');
  assert.ok((await area.inputValue()).includes(`\n    ${broken}\n`));
  await closeGame();

  await restore('main.s');
  assert.equal(await readFile(main, 'utf8'), original);
  await until('el editor no muestra el código restaurado', async () => await area.inputValue() === original);

  await page.locator('.studio-tree-scroll').getByText('level', { exact: true }).click();
  await page.getByTitle(/^0,0 · (?!empty)/).waitFor();
  await fillAndPaint();
  await restore('level.tmx');
  await page.getByTitle('0,0 · empty', { exact: true }).waitFor();
  await restore('tiles.png');
  const fixed = await play('8-juego-restaurado');
  assert.equal(fixed.cyan, 0, 'el tile restaurado sigue cambiado en el juego');
  await closeGame();
}

/** Borrar el proyecto que está abierto: cancelar no hace nada; confirmar lo quita y vuelve a la portada. */
async function remove() {
  const folders = async () => (await readdir(projects.dir)).join();
  await page.getByRole('button', { name: 'ARCHIVO' }).click();
  await page.getByRole('button', { name: 'Abrir o borrar proyecto…' }).click();
  const button = page.getByRole('button', { name: 'Borrar mijuego' });
  await button.click();
  await shot('11-borrar');
  await page.getByRole('button', { name: 'Cancelar' }).last().click();
  assert.equal(await folders(), 'mijuego');
  await button.click();
  await page.getByRole('button', { name: 'Borrar', exact: true }).click();
  await page.getByText('Todavía no hay proyectos.').waitFor();
  assert.equal(await folders(), '');
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).waitFor();
}

/** Rellenar con el primer tile y pintar encima; un relleno por error se deshace de una vez. */
async function fillAndPaint() {
  await page.getByTitle('Abrir inspector').click();
  const tiles = await page.locator('.studio-inspector img').boundingBox();
  const pick = (x, y) => page.mouse.click(tiles.x + tiles.width * x, tiles.y + tiles.height * y);
  const drag = async (from, to) => {
    const [a, b] = await Promise.all([from, to].map((col) => page.getByTitle(new RegExp(`^${col},1 · `)).boundingBox()));
    await page.mouse.move(a.x + 9, a.y + 6);
    await page.mouse.down();
    await page.mouse.move(b.x + 9, b.y + 6, { steps: 12 });
    await page.mouse.up();
  };
  const row = (tile) => page.locator(`[title^="1"][title$=",1 · tile ${tile}"]`);   // columnas 1 y 10 a 19
  await pick(0.25, 0.25);
  await page.keyboard.press('f');
  await drag(1, 5);
  assert.equal(await row(0).count(), 11);
  await pick(0.75, 0.75);
  await drag(1, 5);   // con el relleno aún activo, cambia todo el fondo
  assert.equal(await row(3).count(), 11);
  await page.keyboard.press('Control+z');
  assert.equal(await row(0).count(), 11, 'deshacer no quita el relleno');
  await page.keyboard.press('s');
  await drag(1, 5);
  await until('no se guarda lo pintado sobre el primer tile', async () => /\n1,4,4,4,4,4,1,1,/.test(await readFile(join(assets, 'level.tmx'), 'utf8')));
}

async function restore(name) {
  await page.getByRole('button', { name: 'ARCHIVO' }).click();
  await page.getByRole('button', { name: `Restaurar «${name}» original…` }).click();
  const done = page.waitForResponse((res) => res.url().endsWith('/restore'));
  await page.getByRole('button', { name: 'Restaurar', exact: true }).click();
  assert.equal((await done).status(), 200);
}

/** En un móvil: pintar con un dedo en el mapa y en el editor de sprites; con dos, solo se desplaza. */
async function phone() {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: await page.context().storageState(),
  });
  const mobile = await context.newPage();
  mobile.on('pageerror', (error) => errors.push(error.message));
  const cdp = await context.newCDPSession(mobile);
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const drag = async (box, columns, rows, [from, to], row, fingers = 1) => {
    const at = (x) => [box.x + (x + 0.5) / columns * box.width, box.y + (row + 0.5) / rows * box.height];
    const points = (x) => [at(x), at(x + 1)].slice(0, fingers);
    await touch('touchStart', ...points(from));
    for (let x = from + 1; x <= to; x++) await touch('touchMove', ...points(x));
    await touch('touchEnd');
  };
  const overflow = () => mobile.evaluate(() => document.documentElement.scrollWidth - innerWidth);

  await mobile.goto(app.url);   // abre solo el último proyecto
  await mobile.getByTitle('Tiles y propiedades').tap();
  const tiles = await mobile.locator('.studio-inspector img').boundingBox();
  await mobile.touchscreen.tap(tiles.x + tiles.width * 0.25, tiles.y + tiles.height * 0.75);   // tile 2
  await mobile.getByTitle('Tiles y propiedades').tap();
  const cell = await mobile.getByTitle('0,1 · empty', { exact: true }).boundingBox();
  await drag({ ...cell, width: cell.width * 20 }, 20, 1, [0, 4], 0);
  await until('no se pinta en el mapa con el dedo', async () => /\n3,3,3,3,3,0,/.test(await readFile(join(assets, 'level.tmx'), 'utf8')));
  await shot('9-movil-mapa', mobile);
  assert.ok(await overflow() <= 0, 'el mapa se sale de la pantalla del móvil');

  await mobile.getByTitle('Explorador', { exact: true }).tap();
  await mobile.locator('.studio-tree-scroll').getByText('sprites', { exact: true }).tap();
  await mobile.locator('.sprite-editor-instance.active').getByTitle('Ink 9 = CPC').tap();
  const box = await mobile.locator('.sprite-editor-instance.active canvas').first().boundingBox();
  await drag(box, 16, 8, [2, 7], 0);
  await shot('10-movil-sprite', mobile);
  const olive = async () => {
    const { width, rgba } = decodePng(await readFile(join(assets, 'sprites.png')));
    return Array.from({ length: width * 8 }, (_, p) => rgba.subarray(p * 4, p * 4 + 3).join() === '128,128,0' ? p : -1).filter((p) => p >= 0);
  };
  await until('no se pinta un sprite con el dedo', async () => (await olive()).join() === '2,3,4,5,6,7');
  await drag(box, 16, 8, [2, 7], 6, 2);
  await mobile.waitForTimeout(2500);   // más que el retardo del guardado
  const painted = (await olive()).filter((p) => p >= 16);
  assert.ok(painted.length <= 1, `con dos dedos se pinta: ${painted}`);
  assert.ok(await overflow() <= 0, 'el editor se sale de la pantalla del móvil');

  // La bienvenida no queda debajo del explorador: tap() falla si algo tapa el botón.
  await mobile.getByRole('button', { name: 'ARCHIVO' }).tap();
  await mobile.getByRole('button', { name: 'Cerrar proyecto' }).tap();
  await mobile.getByRole('button', { name: 'Nuevo proyecto', exact: true }).tap({ timeout: 5000 });
  await mobile.getByLabel('Nombre').waitFor();
  await context.close();
}

/** Quita el emulador de en medio: sin GPU acapara la CPU y el editor no responde. */
function closeGame() { return page.getByTitle('Cerrar panel').click(); }

async function until(message, check) {
  for (const limit = Date.now() + 40_000; !await check(); await new Promise((ok) => setTimeout(ok, 300))) {
    if (Date.now() > limit) throw new Error(message);
  }
}

async function shot(name, from = page) {
  if (shots) await from.screenshot({ path: join(shots, `${name}.png`) });
}

async function startApp() {
  const image = process.env.E2E_IMAGE;
  if (!image) {
    const webDir = fileURLToPath(new URL('../dist', import.meta.url));
    const server = createApp({ pbUrl: lobobase.url, projectsDir: projects.dir, glasnostRoot: GLASNOST_ROOT, bluepixelDir: BLUEPIXEL_WEB, webDir });
    return { url: `${await listen(server)}/`, stop: () => close(server) };
  }
  // Mismas restricciones que compose.yml.
  await chmod(projects.dir, 0o777);
  const port = 18080, name = `cpc-ide-e2e-${process.pid}`;
  const docker = spawn('docker', ['run', '--rm', '--name', name, '--network', 'host', '--user', '1000:1000', '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges:true', '--memory', '1g', '--pids-limit', '200', '-v', `${projects.dir}:/projects`,
    '-e', `PORT=${port}`, '-e', `PB_URL=${lobobase.url}`, '-e', 'PROJECTS_DIR=/projects', image], { stdio: 'inherit' });
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; !await fetch(`${url}healthz`).then((r) => r.ok, () => false); i++) {
    if (i > 60 || docker.exitCode !== null) throw new Error('El contenedor no arranca');
    await new Promise((ok) => setTimeout(ok, 500));
  }
  return { url, stop: () => new Promise((ok) => { docker.on('exit', ok); spawn('docker', ['rm', '-f', name]); }) };
}
