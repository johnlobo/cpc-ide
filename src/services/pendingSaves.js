// Guardados con retardo de los editores. ▶ y los cambios de vista los vuelcan antes de seguir.
const pending = new Map()
const running = new Map()

export function scheduleSave(key, save, delay) {
  clearTimeout(pending.get(key)?.timer)
  pending.set(key, { save, timer: setTimeout(() => { start(key).catch(() => {}) }, delay) })
}

function start(key) {
  const { save, timer } = pending.get(key)
  clearTimeout(timer)
  pending.delete(key)
  // Dos guardados de la misma cosa van en orden.
  const work = (running.get(key) ?? Promise.resolve()).catch(() => {}).then(save)
  running.set(key, work)
  const forget = () => { if (running.get(key) === work) running.delete(key) }
  work.then(forget, forget)
  return work
}

/** Espera a que todo esté guardado; falla si algún guardado falla. */
export async function flushSaves() {
  await Promise.all([...[...pending.keys()].map(start), ...running.values()])
}

export const hasPendingSaves = () => pending.size + running.size > 0
