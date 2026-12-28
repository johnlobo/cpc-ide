import { useEffect, useState } from 'react'
import { loadCode } from '../services/projectService'

export default function CodeView({ projectId, file, onClose }) {
  const [text, setText] = useState('Cargando…')
  useEffect(() => {
    let cancelled = false
    loadCode(projectId, file).then(t => { if (!cancelled) setText(t) }, e => { if (!cancelled) setText(e.message) })
    return () => { cancelled = true }
  }, [projectId, file])

  return (
    <div className="ide-code">
      <header><strong>{file}</strong><span>solo lectura</span><button title="Cerrar" onClick={onClose}>×</button></header>
      <pre>{text}</pre>
    </div>
  )
}
