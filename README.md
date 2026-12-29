# CPC-IDE

IDE visual para crear juegos de Amstrad CPC con [GlasnostFWK](https://github.com/johnlobo/GlasnostFWK) sin usar
la consola: crear un proyecto, editar tiles, sprites y mapa, y pulsar ▶ para compilarlo y jugarlo en
[BluePixel](https://github.com/johnlobo/BluePixel) dentro del navegador. El editor viene de webtile.

## Qué hay

- `src/`: la web (React + Vite).
- `server/`: servidor sin dependencias. Sirve la web, comprueba la sesión y ejecuta `glasnost`.
- `pb/colecciones.json`: colecciones de LoboBase (de quién es cada proyecto y preferencias).
- `test/`: pruebas del servidor y `e2e.mjs`, el recorrido completo en un navegador.

El IDE solo escribe los PNG y TMX declarados en `assets/assets.json`; título y memoria los cambia
`glasnost config`, que solo toca sus ficheros generados. El código escrito a mano solo cambia
cuando lo editas tú; lo generado se ve pero no se edita. «ARCHIVO → Restaurar original» devuelve un fichero
a como estaba al crear el proyecto (el primer commit de `glasnost new`).

## Desarrollo

Hacen falta Node 24 y, junto a este repositorio, GlasnostFWK (con `glasnost doctor` sin errores) y BluePixel.

```sh
npm ci
npm run build
PB_URL=https://cpc-ide.apps.vps1.digitalpartners.es PROJECTS_DIR=../proyectos \
GLASNOST_ROOT=../GlasnostFWK BLUEPIXEL_WEB=../BluePixel/web npm start   # http://localhost:8080
```

Con el servidor en marcha, `npm run dev` da recarga automática en http://localhost:5180. Para entrar desde
`localhost`, esa dirección tiene que estar entre los retornos de la app en LoboBase.

```sh
npm test                              # servicios de la web y servidor (compila juegos de verdad)
npx playwright install chromium       # solo la primera vez
npm run test:e2e                      # necesita `npm run build`; E2E_SHOTS=carpeta guarda capturas
```

## Puesta en marcha en LoboBase

1. Aplicar `pb/colecciones.json` a la app `cpc-ide`.
2. Dar de alta el retorno `https://cpc-ide.vps1.digitalpartners.es/`.
3. Añadir al grupo `cpc-ide-users` a quien pueda entrar.

Compilar ejecuta `make`: **quien entra puede ejecutar comandos dentro del contenedor** y leer los proyectos
de los demás. Antes de dar acceso a otras personas hay que aislar cada compilación.

## Despliegue

Al publicar una release, `.github/workflows/release.yml` construye `ghcr.io/johnlobo/cpc-ide`
y la despliega en el servidor:

```sh
gh release create vX.Y.Z --target main --generate-notes
```

Las versiones de GlasnostFWK y BluePixel se fijan en el `Dockerfile` (`GLASNOST_REV`, `BLUEPIXEL_REV`).
El contenedor escucha en `PORT` (8080), responde en `/healthz` y funciona con el usuario 1000.
Los proyectos se guardan en `PROJECTS_DIR` (`/projects`, un volumen). `compose.yml` es copia del que usa
el servidor: el despliegue no lo actualiza, así que un cambio aquí hay que copiarlo también allí.
