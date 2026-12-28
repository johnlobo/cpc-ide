import { useState } from 'react'
import PixelHeading from './PixelHeading'

export default function NewProjectModal({ busy, error, onConfirm, onCancel }) {
  const [folder, setFolder] = useState('')
  const [title, setTitle] = useState('')
  const [template, setTemplate] = useState('ecs-welcome')
  const valid = /^[a-z][a-z0-9]{0,23}$/.test(folder)

  const submit = event => {
    event.preventDefault()
    if (valid && !busy) onConfirm({ folder, title: title.trim() || folder.toUpperCase(), template })
  }

  return (
    <div className="ide-overlay">
      <form className="pixel-panel ide-dialog" onSubmit={submit}>
        <PixelHeading>NUEVO PROYECTO</PixelHeading>
        <label className="pixel-label" htmlFor="new-folder">Nombre</label>
        <input id="new-folder" className="pixel-input" autoFocus maxLength={24} value={folder} placeholder="mijuego"
          onChange={e => setFolder(e.target.value.toLowerCase())} />
        <small>Minúsculas y números, empezando por letra. No se puede cambiar después.</small>
        <label className="pixel-label" htmlFor="new-title">Título en pantalla</label>
        <input id="new-title" className="pixel-input" maxLength={40} value={title} placeholder="MI JUEGO" onChange={e => setTitle(e.target.value)} />
        <label className="pixel-label" htmlFor="new-template">Plantilla</label>
        <select id="new-template" className="pixel-input" value={template} onChange={e => setTemplate(e.target.value)}>
          <option value="ecs-welcome">Juego de ejemplo (sprites y mapa)</option>
          <option value="minimal">Mínima (solo código, sin gráficos)</option>
        </select>
        {error && <div className="msg-error" role="alert">{error}</div>}
        <div className="ide-actions">
          <button className="btn-pixel" disabled={!valid || busy}>{busy ? 'Creando…' : 'Crear'}</button>
          <button type="button" className="btn-ghost" disabled={busy} onClick={onCancel}>Cancelar</button>
        </div>
      </form>
    </div>
  )
}
