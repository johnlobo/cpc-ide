import { useEffect, useRef, useState } from 'react'
import { loadCode, saveCode } from '../services/projectService'
import { GENERATED } from '../services/codeFiles'

/** Editor de un fichero de código. `target` = { line } lleva a esa línea. */
export default function CodeView({ projectId, file, target, onSave, onClose }) {
  const [text, setText] = useState(null)
  const [error, setError] = useState(null)
  const areaRef = useRef(null)
  const linesRef = useRef(null)
  const readOnly = GENERATED.test(file)
  const loaded = text !== null

  useEffect(() => {
    let cancelled = false
    setText(null)
    setError(null)
    loadCode(projectId, file).then(t => { if (!cancelled) setText(t) }, e => { if (!cancelled) setError(e.message) })
    return () => { cancelled = true }
  }, [projectId, file])

  useEffect(() => {
    const area = areaRef.current
    if (!loaded || !target || !area) return
    const lines = area.value.split('\n')
    const start = lines.slice(0, target.line - 1).join('\n').length + (target.line > 1 ? 1 : 0)
    area.focus()
    area.setSelectionRange(start, start + (lines[target.line - 1]?.length ?? 0))
    area.scrollTop = (target.line - 1) * parseFloat(getComputedStyle(area).lineHeight) - area.clientHeight / 3
  }, [loaded, target])

  const change = value => {
    setText(value)
    onSave(`code:${file}`, () => saveCode(projectId, file, value))
  }

  const onKeyDown = event => {
    if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || readOnly) return
    event.preventDefault()
    document.execCommand('insertText', false, '    ')   // así Ctrl+Z también lo deshace
  }

  return (
    <div className="ide-code">
      <header><strong>{file}</strong><span>{readOnly ? 'lo genera el IDE: solo lectura' : ''}</span><button title="Cerrar" onClick={onClose}>×</button></header>
      {!loaded ? <p>{error ?? 'Cargando…'}</p> : (
        <div className="ide-code-body">
          <pre ref={linesRef} aria-hidden="true">{text.split('\n').map((_, i) => i + 1).join('\n')}</pre>
          <textarea
            ref={areaRef} aria-label={file} value={text} readOnly={readOnly} wrap="off"
            spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off"
            onChange={event => change(event.target.value)} onKeyDown={onKeyDown}
            onScroll={event => { linesRef.current.scrollTop = event.target.scrollTop }}
          />
        </div>
      )}
    </div>
  )
}
