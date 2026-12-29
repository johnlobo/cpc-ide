/** Lo que escribe `glasnost config`: se ve pero no se edita. */
export const GENERATED = /^(generated\/|glasnost\.\w+\.json$)/

/** Errores del ensamblador y del enlazador en la salida de `glasnost build`: [{ file, line, where, message }]. `file` es null si no se puede abrir. */
export function buildErrors(log, files) {
  const found = new Map()
  for (const text of log.split('\n')) {
    const asm = /^src\/(\S+?):(\d+): Error: (?:<\w> )?(.+)$/.exec(text)
    const link = /^\?ASlink-Warning-Undefined Global '(.+?)' referenced by module '(.+?)'/.exec(text)
    if (asm) {
      const file = asm[1].replace(/^game\//, '')   // la compilación copia el proyecto en src/game
      found.set(text, { file: asm[1].startsWith('game/') && files.includes(file) ? file : null, line: Number(asm[2]), where: `${file}:${asm[2]}`, message: asm[3] })
    } else if (link) found.set(text, { file: null, where: link[2], message: `«${link[1]}» no está definido en ningún fichero` })
  }
  return [...found.values()]
}
