import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSaves, hasPendingSaves, scheduleSave } from './pendingSaves'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('guarda una sola vez, con lo último', async () => {
  const saved = []
  scheduleSave('a', async () => { saved.push(1) }, 1000)
  scheduleSave('a', async () => { saved.push(2) }, 1000)
  await vi.advanceTimersByTimeAsync(1000)
  expect(saved).toEqual([2])
  expect(hasPendingSaves()).toBe(false)
})

it('flush espera a lo pendiente y a lo que ya se está guardando, en orden', async () => {
  const saved = []
  let release
  scheduleSave('a', () => new Promise(ok => { release = () => { saved.push(1); ok() } }), 10)
  await vi.advanceTimersByTimeAsync(10)
  scheduleSave('a', async () => { saved.push(2) }, 1000)
  const flushed = flushSaves()
  release()
  await flushed
  expect(saved).toEqual([1, 2])
})

it('flush falla si no se puede guardar', async () => {
  scheduleSave('a', async () => { throw new Error('sin red') }, 1000)
  await expect(flushSaves()).rejects.toThrow('sin red')
  expect(hasPendingSaves()).toBe(false)
})
