import { useEffect, useState } from 'react'
import { listProjects } from '../services/projectService'
import PixelHeading from './PixelHeading'

export default function LoadProjectModal({ onLoad, onCancel }) {
  const [projects, setProjects] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => { listProjects().then(setProjects, e => setError(e.message)) }, [])

  return (
    <div className="ide-overlay">
      <div className="pixel-panel ide-dialog">
        <PixelHeading>ABRIR PROYECTO</PixelHeading>
        {error && <div className="msg-error" role="alert">{error}</div>}
        {!projects && !error && <p>Cargando…</p>}
        {projects?.length === 0 && <p>Todavía no hay proyectos.</p>}
        <div className="ide-list">
          {projects?.map(p => (
            <button key={p.id} onClick={() => onLoad(p.id)}>
              <strong>{p.name}</strong><span>{p.id}{p.mine ? '' : ' · sin dueño conocido'}</span>
            </button>
          ))}
        </div>
        <div className="ide-actions"><button className="btn-ghost" onClick={onCancel}>Cancelar</button></div>
      </div>
    </div>
  )
}
