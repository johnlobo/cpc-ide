import { useEffect, useState } from 'react'
import { listProjects } from '../services/projectService'
import PixelHeading from './PixelHeading'

export default function LoadProjectModal({ onLoad, onDelete, onCancel }) {
  const [projects, setProjects] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => { listProjects().then(setProjects, e => setError(e.message)) }, [])

  const remove = async project => {
    if (await onDelete(project)) setProjects(list => list.filter(p => p.id !== project.id))
  }

  return (
    <div className="ide-overlay">
      <div className="pixel-panel ide-dialog">
        <PixelHeading>ABRIR PROYECTO</PixelHeading>
        {error && <div className="msg-error" role="alert">{error}</div>}
        {!projects && !error && <p>Cargando…</p>}
        {projects?.length === 0 && <p>Todavía no hay proyectos.</p>}
        <div className="ide-list">
          {projects?.map(p => (
            <div key={p.id} className="ide-list-row">
              <button onClick={() => onLoad(p.id)}>
                <strong>{p.name}</strong><span>{p.id}{p.mine ? '' : ' · sin dueño conocido'}</span>
              </button>
              {p.mine && <button className="ide-delete" aria-label={`Borrar ${p.id}`} onClick={() => remove(p)}>Borrar</button>}
            </div>
          ))}
        </div>
        <div className="ide-actions"><button className="btn-ghost" onClick={onCancel}>Cancelar</button></div>
      </div>
    </div>
  )
}
