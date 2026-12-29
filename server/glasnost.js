// Ejecuta el CLI de GlasnostFWK, de uno en uno, y lee el git de los proyectos. Es el único sitio que lanza procesos.
import { execFile, spawn } from 'node:child_process';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

const TIMEOUT = 120_000;
let queue = Promise.resolve();

/** Devuelve el código de salida; `onText` recibe la salida según llega. */
export function glasnost(root, args, onText) {
  const run = queue.then(() => new Promise((resolve) => {
    const env = {
      PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'C.UTF-8', GLASNOST_LANG: 'es',
      PYTHONUNBUFFERED: '1', PYTHONDONTWRITEBYTECODE: '1',
      // `glasnost new` hace el primer commit del proyecto.
      GIT_AUTHOR_NAME: 'CPC-IDE', GIT_AUTHOR_EMAIL: 'cpc-ide@localhost',
      GIT_COMMITTER_NAME: 'CPC-IDE', GIT_COMMITTER_EMAIL: 'cpc-ide@localhost',
    };
    const child = spawn(join(root, 'bin', 'glasnost'), args, { cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      onText('\nSe ha superado el tiempo máximo.\n');
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* ya había terminado */ }
    }, TIMEOUT);
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', (text) => onText(stripVTControlCharacters(text)));
    }
    child.on('error', (error) => { clearTimeout(timer); onText(`${error.message}\n`); resolve(1); });
    child.on('close', (code) => { clearTimeout(timer); resolve(code ?? 1); });
  }));
  queue = run;
  return run;
}

/** Contenido de un fichero en el primer commit del proyecto (el de `glasnost new`), o null si no está. */
export async function originalFile(dir, path) {
  const git = (...args) => new Promise((resolve) => {
    execFile('git', [`--git-dir=${join(dir, '.git')}`, ...args], { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => resolve(error ? null : stdout));
  });
  const first = (await git('rev-list', '--max-parents=0', 'HEAD'))?.toString().trim().split('\n').at(-1);
  return first ? git('show', `${first}:${path}`) : null;
}
