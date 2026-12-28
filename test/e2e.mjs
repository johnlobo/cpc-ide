// Criterio de terminado del paso 1: crear un proyecto desde el diálogo, cambiar un tile, pulsar ▶
// y ver el cambio en el juego. Con E2E_IMAGE se prueba esa imagen Docker en vez del código local.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdir, readFile } from 'node:fs/promises';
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

/** Quita el emulador de en medio: sin GPU acapara la CPU y el editor no responde. */
function closeGame() { return page.getByTitle('Cerrar panel').click(); }

async function until(message, check) {
  for (const limit = Date.now() + 40_000; !await check(); await new Promise((ok) => setTimeout(ok, 300))) {
    if (Date.now() > limit) throw new Error(message);
  }
}

async function shot(name) {
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`) });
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
