// PNG mínimo: lee 8 bits por canal sin entrelazar (gris, RGB, paleta, RGBA) y escribe RGB,
// el mismo tipo que usan los assets de Glasnost.
import { inflateSync, deflateSync, crc32 } from 'node:zlib';
import { HttpError } from './errors.js';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 6: 4 };
const MAX_SIDE = 1024;

export function readSize(file) {
  if (file.length < 33 || !file.subarray(0, 8).equals(SIGNATURE)) throw new HttpError(422, 'El fichero no es un PNG válido');
  return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
}

/** Devuelve { width, height, rgba }. */
export function decodePng(file) {
  const { width, height } = readSize(file);
  const [depth, type, , , interlace] = file.subarray(24, 29);
  const channels = CHANNELS[type];
  if (depth !== 8 || !channels || interlace) throw new HttpError(422, 'PNG no compatible: usa 8 bits por canal, sin entrelazado');
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) throw new HttpError(422, `La imagen supera ${MAX_SIDE}×${MAX_SIDE}`);

  const idat = [];
  let palette = null, alpha = null;
  for (let at = 8; at + 12 <= file.length;) {
    const size = file.readUInt32BE(at);
    const name = file.toString('latin1', at + 4, at + 8);
    const data = file.subarray(at + 8, at + 8 + size);
    if (name === 'IDAT') idat.push(data);
    if (name === 'PLTE') palette = data;
    if (name === 'tRNS') alpha = data;
    at += 12 + size;
  }
  const stride = width * channels;
  let raw;
  try { raw = inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * height }); } catch { raw = Buffer.alloc(0); }
  if (raw.length !== (stride + 1) * height || (type === 3 && !palette)) throw new HttpError(422, 'El PNG está dañado');

  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const at = y * stride + i;
      const left = i >= channels ? pixels[at - channels] : 0;
      const up = y ? pixels[at - stride] : 0;
      const corner = y && i >= channels ? pixels[at - stride - channels] : 0;
      pixels[at] = raw[y * (stride + 1) + 1 + i] + predict(filter, left, up, corner);
    }
  }

  const rgba = Buffer.alloc(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    const v = pixels[p * channels];
    let color;
    if (type === 0) color = [v, v, v, 255];
    else if (type === 3) color = [palette[v * 3], palette[v * 3 + 1], palette[v * 3 + 2], alpha?.[v] ?? 255];
    else color = [v, pixels[p * channels + 1], pixels[p * channels + 2], channels === 4 ? pixels[p * channels + 3] : 255];
    rgba.set(color, p * 4);
  }
  return { width, height, rgba };
}

function predict(filter, left, up, corner) {
  if (filter === 0) return 0;
  if (filter === 1) return left;
  if (filter === 2) return up;
  if (filter === 3) return (left + up) >> 1;
  const estimate = left + up - corner;
  const a = Math.abs(estimate - left), b = Math.abs(estimate - up), c = Math.abs(estimate - corner);
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

/** `rgb`: width*height*3 bytes. */
export function encodePng(width, height, rgb) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) rows.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

function chunk(name, data) {
  const body = Buffer.concat([Buffer.from(name, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  out.set(body, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}
