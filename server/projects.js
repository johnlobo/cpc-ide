// Proyectos Glasnost en disco. El IDE solo escribe los PNG y TMX que declara assets/assets.json
// y el código que edita el usuario; nunca lo que genera `glasnost config`.
import { randomUUID } from 'node:crypto';
import { readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { join, posix, relative, sep } from 'node:path';
import { GENERATED } from '../src/services/codeFiles.js';
import { CPC_COLORS } from '../src/services/mapImageImport.js';
import { HttpError } from './errors.js';
import { originalFile } from './glasnost.js';
import { decodePng, encodePng, readSize } from './png.js';
import { readLayer, writeLayer } from './tmx.js';

export const FOLDER = /^[a-z][a-z0-9_]{0,23}$/;   // NAME_RE de glasnost_project.py
const CODE = /\.(s|inc|h|c|mk|json|md)$/;
const RGB = CPC_COLORS.map((hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)));

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
const optional = (error) => { if (error.code === 'ENOENT') return null; throw error; };

async function save(file, data) {
  await writeFile(file + '.tmp', data);
  await rename(file + '.tmp', file);
}

export function createProjects(root) {
  const dirOf = (folder) => join(root, folder);

  async function list() {
    const entries = await readdir(root, { withFileTypes: true });
    const found = await Promise.all(entries.filter((e) => e.isDirectory() && FOLDER.test(e.name)).map(async (e) => {
      const project = await readJson(join(root, e.name, 'glasnost.project.json')).catch(() => null);
      return project && { folder: e.name, title: project.title || e.name };
    }));
    return found.filter(Boolean);
  }

  async function manifest(folder) {
    const data = await readJson(join(dirOf(folder), 'glasnost.manifest.json')).catch(optional);
    if (!data) throw new HttpError(404, 'El proyecto no existe');
    return data;
  }

  /** La plantilla `minimal` no tiene assets. */
  const assets = async (folder) =>
    (await readJson(join(dirOf(folder), 'assets', 'assets.json')).catch(optional)) ?? { images: [], tilemaps: [] };

  /** Ruta real de un fichero de assets/, sin salir del proyecto ni por `..` ni por enlaces. */
  async function assetPath(folder, source) {
    const base = await realpath(join(dirOf(folder), 'assets'));
    const file = await realpath(join(base, source)).catch(optional);
    if (!file) throw new HttpError(404, `No existe assets/${source}`);
    if (!file.startsWith(base + sep)) throw new HttpError(403, 'Fichero fuera del proyecto');
    return file;
  }

  async function image(folder, source) {
    const config = await assets(folder);
    const entry = (config.images ?? []).find((i) => i.source === source);
    if (!entry) throw new HttpError(404, 'La imagen no está en assets.json');
    const palette = (await readJson(await assetPath(folder, config.palette))).values;
    return { entry, palette, file: await assetPath(folder, source) };
  }

  async function map(folder, source) {
    const entry = ((await assets(folder)).tilemaps ?? []).find((m) => m.source === source);
    if (!entry) throw new HttpError(404, 'El mapa no está en assets.json');
    const file = await assetPath(folder, source);
    return { entry, file, text: await readFile(file, 'utf8') };
  }

  async function codeFiles(folder, at = '') {
    const entries = await readdir(join(dirOf(folder), at), { withFileTypes: true });
    const nested = await Promise.all(entries.sort((a, b) => a.name.localeCompare(b.name)).map((e) => {
      const path = posix.join(at, e.name);
      if (e.isDirectory()) return ['.git', 'build', 'assets'].includes(path) ? [] : codeFiles(folder, path);
      return e.isFile() && CODE.test(e.name) ? [path] : [];
    }));
    return nested.flat();
  }

  async function codePath(folder, file, write = false) {
    await manifest(folder);
    if (!(await codeFiles(folder)).includes(file)) throw new HttpError(404, 'El fichero no existe');
    if (write && GENERATED.test(file)) throw new HttpError(403, 'Este fichero lo genera glasnost y no se puede editar');
    return join(await realpath(dirOf(folder)), file);
  }

  return {
    dirOf, list, manifest,

    /** Primero se aparta: si algo falla a medias, no queda un proyecto incompleto a la vista. */
    async remove(folder) {
      const trash = join(root, `.borrado-${randomUUID()}`);
      await rename(dirOf(folder), trash);
      await rm(trash, { recursive: true, force: true });
    },

    async open(folder) {
      const [target, project, config] = await Promise.all([
        manifest(folder), readJson(join(dirOf(folder), 'glasnost.project.json')), assets(folder),
      ]);
      return {
        folder, title: project.title, template: project.template,
        profile: target.profile, extendedMemory: target.extended_memory === true, amsdosName: target.amsdos_name,
        images: await Promise.all((config.images ?? []).map(async ({ source, width, height, tiles }) =>
          ({ source, tileW: width, tileH: height, tiles, ...readSize(await readFile(await assetPath(folder, source))) }))),
        maps: await Promise.all((config.tilemaps ?? []).map(async ({ source, layer }) => {
          const { width, height, tileW, tileH } = readLayer(await readFile(await assetPath(folder, source), 'utf8'), layer);
          return { source, layer, width, height, tileW, tileH };
        })),
        code: await codeFiles(folder),
      };
    },

    async readImage(folder, source) {
      const { entry, palette, file } = await image(folder, source);
      const { width, height, rgba } = decodePng(await readFile(file));
      const inks = new Map(palette.map((color, ink) => [RGB[color].join(), ink]).reverse());
      const pixels = Array.from({ length: width * height }, (_, p) => {
        if (rgba[p * 4 + 3] < 128) return 0;
        const ink = inks.get(rgba.subarray(p * 4, p * 4 + 3).join());
        if (ink === undefined) {
          throw new HttpError(422, `${source}: el color del píxel (${p % width}, ${Math.floor(p / width)}) no está en la paleta del proyecto`);
        }
        return ink;
      });
      return { width, height, tileW: entry.width, tileH: entry.height, palette, pixels };
    },

    async writeImage(folder, source, pixels) {
      const { palette, file } = await image(folder, source);
      const { width, height } = readSize(await readFile(file));
      if (!Array.isArray(pixels) || pixels.length !== width * height) throw new HttpError(400, `La imagen debe medir ${width}×${height}`);
      if (!pixels.every((ink) => Number.isInteger(ink) && ink >= 0 && ink < palette.length)) throw new HttpError(400, 'Hay tintas fuera de la paleta');
      await save(file, encodePng(width, height, Buffer.from(pixels.flatMap((ink) => RGB[palette[ink]]))));
    },

    async readMap(folder, source) {
      const { entry, text } = await map(folder, source);
      const layer = readLayer(text, entry.layer);
      const { image: picture, ...tileset } = layer.tileset;
      return { ...layer, tileset: { ...tileset, source: posix.join(posix.dirname(source), picture) } };
    },

    async writeMap(folder, source, cells) {
      const { entry, file, text } = await map(folder, source);
      const { width, height, tileset } = readLayer(text, entry.layer);
      if (!Array.isArray(cells) || cells.length !== width * height) throw new HttpError(400, `El mapa debe medir ${width}×${height}`);
      if (!cells.every((gid) => Number.isInteger(gid) && gid >= 0 && gid < tileset.firstgid + tileset.tileCount)) throw new HttpError(400, 'Hay tiles que no existen');
      const next = writeLayer(text, entry.layer, cells);
      if (next !== text) await save(file, next);
    },

    readCode: async (folder, file) => readFile(await codePath(folder, file), 'utf8'),

    async writeCode(folder, file, text) {
      const path = await codePath(folder, file, true);
      if (typeof text !== 'string') throw new HttpError(400, 'Falta el texto');
      const old = await readFile(path);
      if (!old.equals(Buffer.from(old.toString('utf8')))) throw new HttpError(422, `${file} no está en UTF-8: al guardarlo se estropearía`);
      await save(path, text);
    },

    /** Vuelve a dejar un fichero como estaba al crear el proyecto. */
    async restore(folder, kind, file) {
      const path = kind === 'code' ? await codePath(folder, file, true)
        : kind === 'map' ? (await map(folder, file)).file
        : kind === 'image' ? (await image(folder, file)).file : null;
      if (!path) throw new HttpError(400, 'Tipo de fichero no válido');
      const dir = await realpath(dirOf(folder));
      const data = await originalFile(dir, relative(dir, path));
      if (!data) throw new HttpError(404, 'El proyecto no conserva el original de este fichero');
      await save(path, data);
    },
  };
}
