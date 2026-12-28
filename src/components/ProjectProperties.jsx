import { useState } from 'react'

/** Lo que cambia `glasnost config`. El perfil de vídeo solo se muestra: por ahora hay uno estable. */
export default function ProjectProperties({ project, onSave }) {
  const [title, setTitle] = useState(project.title)
  const [extendedMemory, setExtendedMemory] = useState(project.extendedMemory)
  const [state, setState] = useState(null)
  const changed = title !== project.title || extendedMemory !== project.extendedMemory

  const save = async event => {
    event.preventDefault()
    setState({ busy: true })
    try { await onSave({ title, extendedMemory }); setState({ message: 'Guardado. Pulsa ▶ para verlo en el juego.' }) }
    catch (error) { setState({ error: error.message }) }
  }

  return (
    <form className="ide-properties" onSubmit={save}>
      <label className="pixel-label" htmlFor="prop-title">Título en pantalla</label>
      <input id="prop-title" className="pixel-input" maxLength={40} value={title} onChange={e => setTitle(e.target.value)} />
      <label className="ide-check">
        <input type="checkbox" checked={extendedMemory} onChange={e => setExtendedMemory(e.target.checked)} /> Memoria extendida (128 KB)
      </label>
      <dl>
        <dt>Carpeta</dt><dd>{project.folder}</dd>
        <dt>Vídeo</dt><dd>{project.profile.replace(/\.json$/, '')}</dd>
        <dt>En el CPC</dt><dd>RUN"{project.amsdosName}</dd>
      </dl>
      <button className="btn-pixel" disabled={!changed || state?.busy}>{state?.busy ? 'Guardando…' : 'Guardar'}</button>
      {state?.error && <div className="msg-error" role="alert">{state.error}</div>}
      {state?.message && <p role="status">{state.message}</p>}
    </form>
  )
}
