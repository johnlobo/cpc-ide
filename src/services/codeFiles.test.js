import { describe, expect, it } from 'vitest'
import { GENERATED, buildErrors } from './codeFiles'

describe('codeFiles', () => {
  it('saca de la salida los errores del ensamblador y del enlazador, sin repetirlos', () => {
    const log = [
      '[assets] base: up to date',
      'src/game/main.s:91: Error: <q> missing or improper operators, terminators, or delimiters',
      'src/game/main.s:91: Error: <q> missing or improper operators, terminators, or delimiters',
      'src/core/system.s:7: Error: <u> undefined symbol encountered during assembly',
      "?ASlink-Warning-Undefined Global 'nada' referenced by module 'game_main'",
      'make: *** [cfg/global_main_makefile.mk:47: obj/game/main.rel] Error 2',
    ].join('\n')
    expect(buildErrors(log, ['main.s'])).toEqual([
      { file: 'main.s', line: 91, where: 'main.s:91', message: 'missing or improper operators, terminators, or delimiters' },
      { file: null, line: 7, where: 'core/system.s:7', message: 'undefined symbol encountered during assembly' },
      { file: null, where: 'game_main', message: '«nada» no está definido en ningún fichero' },
    ])
  })

  it('distingue lo generado del código propio', () => {
    expect(['generated/project.inc', 'glasnost.project.json', 'glasnost.manifest.json', 'main.s', 'src/generated.s'].map(f => GENERATED.test(f)))
      .toEqual([true, true, true, false, false])
  })
})
