# CPC-IDE

IDE visual para crear juegos de Amstrad CPC con GlasnostFWK, sin usar la consola.

Por ahora solo contiene un servidor mínimo con una página provisional y el despliegue automático.

## Desarrollo

```sh
npm start   # http://localhost:8080
npm test
```

## Despliegue

Al publicar una release, `.github/workflows/release.yml` construye `ghcr.io/johnlobo/cpc-ide`
y la despliega en el servidor:

```sh
gh release create vX.Y.Z --target main --generate-notes
```

El contenedor debe escuchar en `PORT` (8080), responder en `/healthz` y funcionar con el usuario 1000.
Los proyectos se guardan en `PROJECTS_DIR` (`/projects`, un volumen). `compose.yml` es copia del que usa
el servidor: el despliegue no lo actualiza, así que un cambio aquí hay que copiarlo también allí.
