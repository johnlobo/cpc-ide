import { useEffect, useRef, useState } from 'react'
import { buildErrors } from '../services/codeFiles'

/** Emulador BluePixel con el último juego compilado y la salida de `glasnost`. */
export default function RunPanel({ game, log, busy, failed, files, onOpenCode, onClose }) {
  const [tab, setTab] = useState('log')
  const logRef = useRef(null)
  const frameRef = useRef(null)

  useEffect(() => { if (busy || failed) setTab('log') }, [busy, failed])
  useEffect(() => { if (game) setTab('game') }, [game])
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight }, [log, tab])

  // `warp` salta el arranque del CPC y casi toda la carga del disco (8 s del CPC).
  const src = game && `bluepixel/index.html?${new URLSearchParams({ embed: 1, warp: 400, disk: game.disk, sym: game.sym, run: game.command })}`

  const errors = failed ? buildErrors(log, files) : []

  const showGame = () => {
    // Si el panel mide menos que la pantalla del emulador, sin suavizado se perderían filas de píxeles.
    frameRef.current.contentDocument.getElementById('screen').style.imageRendering = 'auto'
    frameRef.current.focus()
  }

  return (
    <section className="ide-run" aria-label="Juego">
      <header>
        <button className={tab === 'game' ? 'active' : ''} disabled={!game} onClick={() => setTab('game')}>Juego</button>
        <button className={tab === 'log' ? 'active' : ''} onClick={() => setTab('log')}>Compilación</button>
        <span role="status">{busy ? 'Compilando…' : failed ? 'No se ha podido compilar' : game ? 'Compilado' : ''}</span>
        <button title="Cerrar panel" onClick={onClose}>×</button>
      </header>
      {src && <iframe key={src} ref={frameRef} title="BluePixel" src={src} allow="autoplay; gamepad; fullscreen" hidden={tab !== 'game'} onLoad={showGame} />}
      {tab === 'log' && errors.length > 0 && (
        <ul className="ide-errors" aria-label="Errores">
          {errors.map((e, i) => (
            <li key={i}>
              {e.file ? <button onClick={() => onOpenCode(e.file, e.line)}>{e.where}</button> : <strong>{e.where}</strong>} {e.message}
            </li>
          ))}
        </ul>
      )}
      {tab === 'log' && <pre ref={logRef}>{log}</pre>}
    </section>
  )
}
