// Cada imagen de assets/assets.json se abre en el editor como un sprite de un solo fotograma.
// La paleta, el tamaño y el número de tiles son del proyecto: aquí no se cambian.
import { compositeFrame, prepareSpriteForEditor, prepareSpriteForStorage } from './spriteLayerModel'
import { get, put } from './api'

const at = (project, source) => `projects/${project}/image?file=${encodeURIComponent(source)}`
const label = source => source.split('/').pop().replace(/\.\w+$/, '')

export const spriteSummaries = project => project.images.map(({ source, width, height }) =>
  ({ id: source, name: label(source), videoMode: 0, width, height }))

export async function loadSprite(project, source) {
  const { width, height, palette, pixels, tileW, tileH } = await get(at(project, source))
  return prepareSpriteForEditor({ id: source, name: label(source), videoMode: 0, width, height, tileW, tileH, palette, frames: [{ pixels }] })
}

export async function saveSprite(project, source, sprite) {
  await put(at(project, source), { pixels: compositeFrame(prepareSpriteForStorage(sprite), 0, 0) })
}
