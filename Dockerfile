# 1) GlasnostFWK con su toolchain. SDCC se compila desde el código fuente: tarda, pero la capa se cachea
#    y solo se repite al cambiar GLASNOST_REV. Ubuntu 24.04 como la CI de GlasnostFWK: SDCC necesita Boost >= 1.79.
#    `install-toolchain` no compila img2cpc, que hace falta para convertir los PNG.
FROM ubuntu:24.04 AS glasnost
RUN apt-get update && apt-get install -y --no-install-recommends \
    bison build-essential ca-certificates flex git libboost-dev python3 zlib1g-dev
ARG GLASNOST_REV=cf90a8697b98a5e082f7598e2309217a8a124504
WORKDIR /opt/glasnost
RUN git init -q . && git fetch -q --depth=1 https://github.com/johnlobo/GlasnostFWK.git $GLASNOST_REV \
 && git checkout -q FETCH_HEAD && rm -rf .git \
 && bin/glasnost install-toolchain \
 && cd .toolchain/cpctelera-next/* \
 && make -C cpctelera/tools/img2cpc \
 && rm -rf .git examples cpctelera/docs cpctelera/tools/sdcc-4.5.0/obj cpctelera/tools/sdcc-4.5.0/src cpctelera/tools/android

# 2) Emulador BluePixel (web ya compilada, con sus ROMs)
FROM glasnost AS bluepixel
ARG BLUEPIXEL_REV=e7afe4960e6b3cf30b3979b2a887caec6a4f9b7d
WORKDIR /opt/bluepixel
RUN git init -q . && git fetch -q --depth=1 https://github.com/johnlobo/BluePixel.git $BLUEPIXEL_REV \
 && git checkout -q FETCH_HEAD

# 3) Web del IDE
FROM node:24-trixie-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# 4) Servicio: el servidor no tiene dependencias de npm. La glibc de trixie es más nueva que la de la etapa 1
FROM node:24-trixie-slim AS app
RUN apt-get update && apt-get install -y --no-install-recommends git libstdc++6 make python3 zlib1g \
 && rm -rf /var/lib/apt/lists/*
COPY --from=glasnost /opt/glasnost /opt/glasnost
COPY --from=bluepixel /opt/bluepixel/web /opt/bluepixel
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY src/services/mapImageImport.js src/services/codeFiles.js ./src/services/
COPY --from=web /app/dist ./dist
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 GLASNOST_ROOT=/opt/glasnost BLUEPIXEL_WEB=/opt/bluepixel
USER 1000:1000
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server/index.js"]

# Pruebas con el toolchain de la imagen: docker build --target test .
FROM app AS test
COPY test ./test
RUN npm run test:server

# Sin --target se construye el servicio
FROM app
