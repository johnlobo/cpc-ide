import { useState } from 'react'

function Section({ title, count, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="studio-tree-section">
      <div className="studio-tree-heading">
        <button className="studio-tree-toggle" onClick={() => setOpen(v => !v)}>
          <span className={open ? 'studio-chevron open' : 'studio-chevron'}>›</span>
          <span>{title}</span>
          <span className="studio-count">{count}</span>
        </button>
      </div>
      {open && <div className="studio-tree-content">{children}</div>}
    </section>
  )
}

function TreeRow({ active, icon, label, meta, onClick }) {
  return (
    <div className={`studio-tree-row${active ? ' active' : ''}`} onClick={onClick}>
      <span className="studio-tree-icon">{icon}</span>
      <span className="studio-tree-label">{label}</span>
      {meta != null && <span className="studio-tree-meta">{meta}</span>}
    </div>
  )
}

export default function StudioExplorer({
  collapsed, onToggle, width, onResizeStart, project,
  maps, activeMapId, onSelectMap, sprites, selectedSpriteId, onSelectSprite, codeFile, onSelectCode,
}) {
  if (collapsed) {
    return (
      <aside className="studio-explorer studio-explorer-collapsed">
        <button className="studio-panel-toggle" title="Abrir explorador" onClick={onToggle}>›</button>
      </aside>
    )
  }

  return (
    <aside className="studio-explorer" style={{ width, flexBasis: width }}>
      <div className="studio-panel-resize-handle right" title="Cambiar ancho" onPointerDown={onResizeStart} />
      <div className="studio-panel-header">
        <div>
          <div className="studio-panel-eyebrow">PROYECTO</div>
          <div className="studio-project-name">{project?.title || 'Ninguno'}</div>
          {project && <div className="studio-project-profile">{project.folder}</div>}
        </div>
        <button className="studio-panel-toggle" title="Plegar explorador" onClick={onToggle}>‹</button>
      </div>

      {!project ? (
        <div className="studio-panel-empty">Crea o abre un proyecto para ver su contenido.</div>
      ) : (
        <div className="studio-tree-scroll">
          <Section title="MAPAS" count={maps.length}>
            {maps.map(map => (
              <TreeRow key={map.id} active={map.id === activeMapId} icon="#" label={map.name} meta={`${map.mapW}×${map.mapH}`} onClick={() => onSelectMap(map.id)} />
            ))}
          </Section>
          <Section title="SPRITES Y TILES" count={sprites.length}>
            {sprites.map(sprite => (
              <TreeRow key={sprite.id} active={sprite.id === selectedSpriteId} icon="◆" label={sprite.name} meta={`${sprite.width}×${sprite.height}`} onClick={() => onSelectSprite(sprite.id)} />
            ))}
          </Section>
          <Section title="CÓDIGO" count={project.code.length}>
            {project.code.map(file => (
              <TreeRow key={file} active={file === codeFile} icon="≡" label={file} onClick={() => onSelectCode(file)} />
            ))}
          </Section>
        </div>
      )}
    </aside>
  )
}
