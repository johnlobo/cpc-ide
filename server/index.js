import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const env = (name) => process.env[name] || (() => { throw new Error(`Falta la variable ${name}`); })();
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || '127.0.0.1';   // la imagen Docker usa 0.0.0.0
const server = createApp({
  pbUrl: env('PB_URL').replace(/\/$/, ''),
  projectsDir: env('PROJECTS_DIR'),
  glasnostRoot: env('GLASNOST_ROOT'),
  bluepixelDir: env('BLUEPIXEL_WEB'),
  webDir: fileURLToPath(new URL('../dist', import.meta.url)),
});
server.listen(port, host, () => console.log(`cpc-ide en http://${host}:${server.address().port}`));

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
  });
}
