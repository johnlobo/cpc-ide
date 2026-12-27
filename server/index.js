import { createApp } from './app.js';

const port = Number(process.env.PORT || 8080);
const server = createApp();
server.listen(port, () => console.log(`cpc-ide en el puerto ${port}`));

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
  });
}
