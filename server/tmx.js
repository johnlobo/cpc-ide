// Lee y escribe las celdas de una capa CSV de Tiled sin tocar el resto del fichero.
import { HttpError } from './errors.js';

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

function locate(text, layer) {
  for (const match of text.matchAll(/<layer\b[^>]*>/g)) {
    if (attr(match[0], 'name') !== layer) continue;
    const end = text.indexOf('</layer>', match.index);
    const data = /<data\b[^>]*>/.exec(text.slice(match.index, end));
    if (!data || attr(data[0], 'encoding') !== 'csv') throw new HttpError(422, `La capa «${layer}» debe estar en CSV`);
    const from = match.index + data.index + data[0].length;
    return { tag: match[0], from, to: text.indexOf('</data>', from) };
  }
  throw new HttpError(422, `El mapa no tiene la capa «${layer}»`);
}

export function readLayer(text, layer) {
  const { tag, from, to } = locate(text, layer);
  const map = text.match(/<map\b[^>]*>/)?.[0] ?? '';
  const tileset = text.match(/<tileset\b[^>]*>/)?.[0] ?? '';
  const image = text.match(/<image\b[^>]*>/)?.[0] ?? '';
  const width = Number(attr(tag, 'width')), height = Number(attr(tag, 'height'));
  const cells = (text.slice(from, to).match(/\d+/g) ?? []).map(Number);
  if (!width || !height || cells.length !== width * height) throw new HttpError(422, 'El mapa está dañado: no cuadran las celdas');
  if (!attr(image, 'source')) throw new HttpError(422, 'El mapa debe llevar el tileset dentro del propio TMX');
  return {
    width, height, cells,
    tileW: Number(attr(map, 'tilewidth')), tileH: Number(attr(map, 'tileheight')),
    tileset: {
      image: attr(image, 'source'), firstgid: Number(attr(tileset, 'firstgid')),
      columns: Number(attr(tileset, 'columns')), tileCount: Number(attr(tileset, 'tilecount')),
    },
  };
}

export function writeLayer(text, layer, cells) {
  const { from, to } = locate(text, layer);
  let next = 0;
  const data = text.slice(from, to).replace(/\d+/g, () => String(cells[next++]));
  return text.slice(0, from) + data + text.slice(to);
}
