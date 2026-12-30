// Proyectos, mapas y tileset sobre los ficheros de Glasnost. Mantiene la interfaz que usaba webtile,
// con el nombre de la carpeta como id de proyecto y la ruta en assets/ como id de mapa.
import { decodeTiles } from './tileCodec'
import { CPC_COLORS, quantizeToPalette } from './mapImageImport'
import { del, get, post, put } from './api'

export const PAGE = { id: 'base', label: 'Mapas', roomIds: [] }   // Glasnost no tiene páginas

const at = (project, kind, file) => `projects/${project}/${kind}?file=${encodeURIComponent(file)}`
const label = source => source.split('/').pop().replace(/\.\w+$/, '')

export const listProjects = async () => (await get('projects')).map(p => ({ id: p.folder, name: p.title, mine: p.mine }))
export const loadProject = project => get(`projects/${project}`)
export const configureProject = (project, changes) => put(`projects/${project}/config`, changes)
export const deleteProject = project => del(`projects/${project}`)
export const loadCode = async (project, file) => (await get(at(project, 'code', file))).text
export const saveCode = (project, file, text) => put(at(project, 'code', file), { text })
/** Devuelve un fichero (`kind`: map, image o code) a como estaba al crear el proyecto. */
export const restoreOriginal = (project, kind, file) => post(`projects/${project}/restore`, { kind, file })

export const mapSummaries = project => project.maps.map(m => ({
  id: m.source, name: label(m.source), tileW: m.tileW, tileH: m.tileH, mapW: m.width, mapH: m.height, pageId: PAGE.id,
}))

export async function loadMap(project, mapId) {
  const data = await get(at(project, 'map', mapId))
  const { columns, firstgid, source } = data.tileset
  const cells = data.cells.map(gid => gid ? Math.floor((gid - firstgid) / columns) * 1000 + (gid - firstgid) % columns : -1)
  return {
    id: mapId,
    name: label(mapId),
    config: { tileW: data.tileW, tileH: data.tileH, mapW: data.width, mapH: data.height, doubleWidth: true, firstgid },
    mapTiles: decodeTiles(cells, data.width, data.height, columns),
    tileset: await loadTileset(project, source),
  }
}

export function saveMap(project, mapId, { firstgid }, mapTiles) {
  return put(at(project, 'map', mapId), { cells: mapTiles.flat().map(tile => tile ? tile.idx + firstgid : 0) })
}

export async function loadTileset(project, source) {
  const { width, height, tileW, tileH, palette, pixels } = await get(at(project, 'image', source))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  pixels.forEach((ink, p) => {
    context.fillStyle = CPC_COLORS[palette[ink]]
    context.fillRect(p % width, Math.floor(p / width), 1, 1)
  })
  const cols = width / tileW, rows = height / tileH
  return { source, palette, canvas, img: canvas, url: canvas.toDataURL(), cols, rows, tileCount: cols * rows, naturalW: width, naturalH: height, tileW, tileH }
}

/** Guarda el tileset; los colores que no son de la paleta pasan a la tinta más parecida. */
export function saveTileset(project, { source, canvas, palette }) {
  const image = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  const { data } = quantizeToPalette(image, palette)
  const colors = palette.map(color => CPC_COLORS[color].toLowerCase())
  const pixels = Array.from({ length: data.length / 4 }, (_, p) => {
    if (image.data[p * 4 + 3] < 128) return 0
    const hex = '#' + [0, 1, 2].map(c => data[p * 4 + c].toString(16).padStart(2, '0')).join('')
    return colors.indexOf(hex)
  })
  return put(at(project, 'image', source), { pixels })
}
