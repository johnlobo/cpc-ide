import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '../contexts/AuthContext'
import NewProjectModal from '../components/NewProjectModal'
import LoadProjectModal from '../components/LoadProjectModal'
import ProjectProperties from '../components/ProjectProperties'
import RunPanel from '../components/RunPanel'
import CodeView from '../components/CodeView'
import TilemapGrid from '../components/TilemapGrid'
import RightSidebar from '../components/RightSidebar'
import Toolbar from '../components/Toolbar'
import SpriteEditor from '../components/SpriteEditor'
import MapGridSettingsModal from '../components/MapGridSettingsModal'
import ConfirmDialog from '../components/ConfirmDialog'
import PixelHeading from '../components/PixelHeading'
import StudioExplorer from '../components/StudioExplorer'
import packageJson from '../../package.json'
import { PAGE, configureProject, deleteProject, loadMap, loadProject, loadTileset, mapSummaries, restoreOriginal, saveMap, saveTileset } from '../services/projectService'
import { spriteSummaries } from '../services/spriteService'
import { loadPreferences, run, savePreferences } from '../services/api'
import { flushSaves, hasPendingSaves, scheduleSave } from '../services/pendingSaves'
import { GENERATED } from '../services/codeFiles'
import { ZOOM_LEVELS } from '../services/constants'
import { activeTabAfterClose, reorderSpriteTabs, restoreSpriteTabs } from '../services/spriteTabs'
import { clearMapSelection, copyMapSelection, moveMapSelection, pasteMapClipboard, transformMapSelection } from '../services/mapSelection'

const NARROW = matchMedia('(max-width: 900px)')   // el explorador y el inspector pasan a ser cajones (ide.css)
const RUN_COVERS = matchMedia('(max-width: 1100px)')   // el panel del juego tapa el editor (ide.css)
const NONE = []   // Glasnost todavía no tiene entidades, apariciones ni conexiones en los mapas

const DEFAULT_MAP_GRID = { visible: true, cellW: 1, cellH: 1, color: '#ffaa00', opacity: 0.55 }

function loadMapGridSettings() {
  try {
    const stored = JSON.parse(localStorage.getItem('webtile.mapGrid') || 'null')
    if (!stored || typeof stored !== 'object') return DEFAULT_MAP_GRID
    return {
      visible: stored.visible !== false,
      cellW: Math.max(1, Number.parseInt(stored.cellW, 10) || 1),
      cellH: Math.max(1, Number.parseInt(stored.cellH, 10) || 1),
      color: /^#[0-9a-f]{6}$/i.test(stored.color) ? stored.color : DEFAULT_MAP_GRID.color,
      opacity: Math.max(0.1, Math.min(1, Number(stored.opacity) || DEFAULT_MAP_GRID.opacity)),
    }
  } catch (_) { return DEFAULT_MAP_GRID }
}

function buildTMX(mapConfig, mapTiles, tileset) {
  const { tileW, tileH, mapW, mapH } = mapConfig
  const tilesetCols = tileset ? Math.floor(tileset.naturalW / tileW) : 1
  const tilesetRows = tileset ? Math.floor(tileset.naturalH / tileH) : 1
  const tileCount   = tilesetCols * tilesetRows

  const tilesetBlock = tileset
    ? `\n <tileset firstgid="1" name="tileset" tilewidth="${tileW}" tileheight="${tileH}" tilecount="${tileCount}" columns="${tilesetCols}">\n  <image source="tileset.png" width="${tileset.naturalW}" height="${tileset.naturalH}"/>\n </tileset>`
    : ''

  const csv = mapTiles.map(row =>
    row.map(tile => tile ? (tile.row * tilesetCols + tile.col + 1) : 0).join(',')
  ).join(',\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.10" tiledversion="1.10.2" orientation="orthogonal" renderorder="right-down" width="${mapW}" height="${mapH}" tilewidth="${tileW}" tileheight="${tileH}" infinite="0" nextlayerid="2" nextobjectid="1">${tilesetBlock}
 <layer id="1" name="background" width="${mapW}" height="${mapH}">
  <data encoding="csv">
${csv}
  </data>
 </layer>
</map>`
}

function downloadText(filename, content) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/xml' }))
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

function NavDropdown({ label, open, disabled, onToggle, children }) {
  const isOpen = open && !disabled
  return (
    <div style={{ position: 'relative' }} data-topnav="true">
      <button
        onClick={disabled ? undefined : onToggle}
        style={{
          display: 'flex', alignItems: 'center', gap: '6px',
          padding: '0 16px', height: '100%', minHeight: '36px',
          background: isOpen ? 'rgba(33,82,255,0.07)' : 'transparent',
          border: 'none', borderBottom: isOpen ? '2px solid var(--accent)' : '2px solid transparent',
          cursor: disabled ? 'not-allowed' : 'pointer',
          fontFamily: "'Roboto', sans-serif",
          fontSize: '11px', fontWeight: 600, letterSpacing: '0.6px',
          color: disabled ? 'var(--text-dim)' : isOpen ? 'var(--accent)' : 'var(--text)',
          opacity: disabled ? 0.4 : 1,
          transition: 'color 0.15s, background 0.15s, border-color 0.15s',
          whiteSpace: 'nowrap',
        }}
        onMouseEnter={e => { if (!disabled && !isOpen) { e.currentTarget.style.color = 'var(--accent)'; e.currentTarget.style.background = 'rgba(33,82,255,0.04)' }}}
        onMouseLeave={e => { if (!disabled && !isOpen) { e.currentTarget.style.color = 'var(--text)'; e.currentTarget.style.background = 'transparent' }}}
      >
        {label}
        <span style={{
          fontSize: '9px', color: disabled ? 'var(--text-dim)' : 'var(--text-dim)',
          transform: isOpen ? 'rotate(180deg)' : 'none',
          transition: 'transform 0.18s', display: 'inline-block', marginTop: '1px',
        }}>▼</span>
      </button>

      {isOpen && (
        <div style={{
          position: 'absolute', top: '100%', left: 0,
          minWidth: '210px', zIndex: 200,
          background: 'var(--panel)',
          borderRadius: '0 0 10px 10px',
          boxShadow: '0 8px 28px rgba(0,0,0,0.12), 0 0 0 1px rgba(0,0,0,0.06)',
        }}>
          {children}
        </div>
      )}
    </div>
  )
}

function NavItem({ label, icon, onClick, accent, disabled }) {
  const baseColor = disabled ? 'var(--text-dim)' : accent === 'amber' ? 'var(--amber)' : accent === 'red' ? 'var(--red)' : 'var(--text)'
  return (
    <button
      onClick={disabled ? undefined : onClick}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: '10px',
        padding: '9px 16px', background: 'transparent', border: 'none',
        cursor: disabled ? 'not-allowed' : 'pointer', textAlign: 'left',
        fontFamily: "'Roboto', sans-serif", fontSize: '13px', fontWeight: 500, letterSpacing: '0.2px',
        color: baseColor, opacity: disabled ? 0.4 : 1,
        transition: 'color 0.12s, background 0.12s',
      }}
      onMouseEnter={e => { if (disabled) return; e.currentTarget.style.background = accent === 'red' ? 'rgba(234,6,6,0.06)' : 'rgba(33,82,255,0.05)'; e.currentTarget.style.color = accent === 'amber' ? 'var(--amber)' : accent === 'red' ? 'var(--red)' : 'var(--accent)' }}
      onMouseLeave={e => { if (disabled) return; e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = baseColor }}
    >
      {icon && <span style={{ fontSize: '10px', color: disabled ? 'var(--text-dim)' : 'var(--accent)', flexShrink: 0, lineHeight: 1, opacity: 0.7 }}>{icon}</span>}
      {label}
    </button>
  )
}

function NavSep() {
  return <div style={{ height: '1px', background: 'var(--border)', margin: '3px 0' }} />
}

function TopNav({ project, hasMap, restorable, onRestore, onNew, onLoad, onClose, onExportTmx, onExportTileset }) {
  const [menu, setMenu] = useState(null)
  const ref = useRef(null)

  useEffect(() => {
    const close = event => { if (!ref.current?.contains(event.target)) setMenu(null) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const toggle = name => setMenu(current => current === name ? null : name)
  const pick = action => () => { setMenu(null); action() }

  return (
    <div ref={ref} className="studio-top-nav" style={{ display: 'flex', alignItems: 'stretch', height: '100%' }}>
      <NavDropdown label="ARCHIVO" open={menu === 'file'} onToggle={() => toggle('file')}>
        <NavItem label="Nuevo proyecto…" icon="✦" onClick={pick(onNew)} />
        <NavItem label="Abrir o borrar proyecto…" icon="▤" onClick={pick(onLoad)} />
        {restorable.length > 0 && <NavSep />}
        {restorable.map(item => (
          <NavItem key={item.kind} label={`Restaurar «${item.name}» original…`} icon="↺" onClick={pick(() => onRestore(item))} />
        ))}
        <NavSep />
        <NavItem label="Cerrar proyecto" icon="✕" disabled={!project} onClick={pick(onClose)} />
      </NavDropdown>
      <NavDropdown label="MAPA" open={menu === 'map'} disabled={!hasMap} onToggle={() => toggle('map')}>
        <NavItem label="Descargar .TMX" icon="⬇" onClick={pick(onExportTmx)} />
        <NavItem label="Descargar tileset PNG" icon="⬇" onClick={pick(onExportTileset)} />
      </NavDropdown>
    </div>
  )
}

function Welcome({ title, children }) {
  return (
    <div className="ide-center">
      <div className="pixel-panel ide-dialog">
        <PixelHeading>{title}</PixelHeading>
        {children}
      </div>
    </div>
  )
}

function Inspector({ collapsed, onToggle, width, onResizeStart, tab, onTabChange, project, onConfigure, sidebar }) {
  if (collapsed) return <aside className="studio-inspector studio-inspector-collapsed"><button className="studio-panel-toggle" title="Abrir inspector" onClick={onToggle}>‹</button></aside>
  return (
    <aside className="studio-inspector" style={{ width, flexBasis: width }}>
      <div className="studio-panel-resize-handle left" title="Cambiar ancho" onPointerDown={onResizeStart} />
      <div className="studio-panel-header studio-inspector-title">
        <div className="studio-panel-eyebrow">INSPECTOR</div>
        <button className="studio-panel-toggle" title="Plegar inspector" onClick={onToggle}>›</button>
      </div>
      <div className="studio-inspector-tabs">
        <button className={tab === 'assets' ? 'active' : ''} onClick={() => onTabChange('assets')}>TILES</button>
        <button className={tab === 'project' ? 'active' : ''} onClick={() => onTabChange('project')}>PROYECTO</button>
      </div>
      <div className={`studio-inspector-content studio-inspector-content-${tab}`}>
        {tab === 'assets' && <RightSidebar {...sidebar} view="assets" embedded />}
        {tab === 'project' && <ProjectProperties key={project.folder} project={project} onSave={onConfigure} />}
      </div>
    </aside>
  )
}

function SpriteTabs({ sprites, openSpriteIds, activeSpriteId, onSelect, onClose, onReorder, onCloseOthers, onCloseAll }) {
  const [draggedId, setDraggedId] = useState(null)
  const [contextMenu, setContextMenu] = useState(null)

  useEffect(() => {
    if (!contextMenu) return
    const close = () => setContextMenu(null)
    window.addEventListener('pointerdown', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('blur', close)
    }
  }, [contextMenu])

  return (
    <div className="sprite-editor-tabs" role="tablist" aria-label="Open sprites">
      {openSpriteIds.map(spriteId => {
        const sprite = sprites.find(item => item.id === spriteId)
        if (!sprite) return null
        const active = spriteId === activeSpriteId
        return (
          <div
            key={spriteId}
            className={`sprite-editor-tab${active ? ' active' : ''}`}
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onSelect(spriteId)}
            onAuxClick={event => { if (event.button === 1) { event.preventDefault(); onClose(spriteId) } }}
            onContextMenu={event => { event.preventDefault(); setContextMenu({ spriteId, x: event.clientX, y: event.clientY }) }}
            draggable
            onDragStart={event => { setDraggedId(spriteId); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', spriteId) }}
            onDragEnd={() => setDraggedId(null)}
            onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move' }}
            onDrop={event => { event.preventDefault(); onReorder(event.dataTransfer.getData('text/plain') || draggedId, spriteId); setDraggedId(null) }}
          >
            <span>{sprite.name || 'Untitled sprite'}</span>
            <button
              title={`Close ${sprite.name || 'sprite'}`}
              aria-label={`Close ${sprite.name || 'sprite'}`}
              onClick={event => { event.stopPropagation(); onClose(spriteId) }}
            >×</button>
          </div>
        )
      })}
      {contextMenu && (
        <div className="sprite-tab-context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} onPointerDown={event => event.stopPropagation()}>
          <button onClick={() => { onClose(contextMenu.spriteId); setContextMenu(null) }}>Close</button>
          <button onClick={() => { onCloseOthers(contextMenu.spriteId); setContextMenu(null) }}>Close Others</button>
          <button onClick={() => { onCloseAll(); setContextMenu(null) }}>Close All</button>
        </div>
      )}
    </div>
  )
}

// ── HomePage ──────────────────────────────────────────────────────────────────

export default function HomePage() {
  const { user, logout } = useAuth()

  // Proyecto
  const [project, setProject] = useState(null)   // respuesta de GET /api/projects/:id
  const projectId = project?.folder ?? null
  const maps = project ? mapSummaries(project) : NONE
  const sprites = project ? spriteSummaries(project) : NONE
  const [codeFile, setCodeFile] = useState(null)
  const [codeTarget, setCodeTarget] = useState(null)   // { line } al venir de un error
  const [codeVersion, setCodeVersion] = useState(0)

  // Mapa activo
  const [activeMapId, setActiveMapId] = useState(null)
  const [mapConfig, setMapConfig] = useState(null)
  const [mapTiles, setMapTiles] = useState(null)
  const [tileset, setTileset] = useState(null)

  // Editor de mapa
  const [selectedTile, setSelectedTile] = useState(null)
  const [backgroundTile, setBackgroundTile] = useState(null)
  const [mapSelection, setMapSelection] = useState(null)
  const [mapClipboard, setMapClipboard] = useState(null)
  const [isMapPasting, setIsMapPasting] = useState(false)
  const [mapPasteMode, setMapPasteMode] = useState('paste')
  const [mapMoveSource, setMapMoveSource] = useState(null)
  const [activeTool, setActiveTool] = useState('stamp')
  const [zoom, setZoom] = useState(2)
  const [showTileIds, setShowTileIds] = useState(() => localStorage.getItem('webtile.showTileIds') === 'true')
  const [mapGridSettings, setMapGridSettings] = useState(loadMapGridSettings)
  const [showMapGridSettings, setShowMapGridSettings] = useState(false)
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)

  // Paneles
  const [saveStatus, setSaveStatus] = useState(null)
  const [explorerCollapsed, setExplorerCollapsed] = useState(NARROW.matches)
  const [inspectorCollapsed, setInspectorCollapsed] = useState(NARROW.matches)
  const [explorerWidth, setExplorerWidth] = useState(() => Math.max(180, Math.min(420, Number(localStorage.getItem('webtile.explorerWidth')) || 244)))
  const [inspectorWidth, setInspectorWidth] = useState(() => Math.max(220, Math.min(480, Number(localStorage.getItem('webtile.inspectorWidth')) || 288)))
  const [inspectorTab, setInspectorTab] = useState('assets')

  // Sprites (una pestaña por imagen)
  const [selectedSpriteId, setSelectedSpriteId] = useState(null)
  const [openSpriteIds, setOpenSpriteIds] = useState([])
  const [spriteVersions, setSpriteVersions] = useState({})
  const [spriteClipboard, setSpriteClipboard] = useState(null)
  const [spriteLayerClipboard, setSpriteLayerClipboard] = useState(null)

  // Compilar y ejecutar
  const [game, setGame] = useState(null)
  const [log, setLog] = useState('')
  const [building, setBuilding] = useState(false)
  const [buildFailed, setBuildFailed] = useState(false)
  const [showRun, setShowRun] = useState(false)

  // Diálogos
  const [newProject, setNewProject] = useState(null)   // { busy, error }
  const [showLoadModal, setShowLoadModal] = useState(false)
  const [dialog, setDialog] = useState(null)

  // Refs para los guardados con retardo
  const projectIdRef_ = useRef(null)
  const mapTilesRef_ = useRef(null)
  const historyRef = useRef([])
  const redoRef = useRef([])

  useEffect(() => { localStorage.setItem('webtile.explorerWidth', String(explorerWidth)) }, [explorerWidth])
  useEffect(() => { localStorage.setItem('webtile.inspectorWidth', String(inspectorWidth)) }, [inspectorWidth])
  useEffect(() => { localStorage.setItem('webtile.showTileIds', String(showTileIds)) }, [showTileIds])
  useEffect(() => { localStorage.setItem('webtile.mapGrid', JSON.stringify(mapGridSettings)) }, [mapGridSettings])
  useEffect(() => {
    if (projectId) localStorage.setItem(`webtile.spriteTabs.${projectId}`, JSON.stringify({ openSpriteIds, activeSpriteId: selectedSpriteId }))
  }, [projectId, openSpriteIds, selectedSpriteId])
  useEffect(() => {
    const warn = event => { if (hasPendingSaves()) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  useEffect(() => {
    const change = () => { setExplorerCollapsed(NARROW.matches); setInspectorCollapsed(NARROW.matches) }
    NARROW.addEventListener('change', change)
    return () => NARROW.removeEventListener('change', change)
  }, [])

  /** En pantallas estrechas, al elegir algo se cierran los cajones. */
  const closeDrawers = () => { if (NARROW.matches) { setExplorerCollapsed(true); setInspectorCollapsed(true) } }

  const startPanelResize = useCallback((event, side) => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = side === 'explorer' ? explorerWidth : inspectorWidth
    const setWidth = side === 'explorer' ? setExplorerWidth : setInspectorWidth
    const minWidth = side === 'explorer' ? 180 : 220
    const maxWidth = side === 'explorer' ? 420 : 480
    const direction = side === 'explorer' ? 1 : -1
    const previousCursor = document.body.style.cursor
    const previousUserSelect = document.body.style.userSelect
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = moveEvent => setWidth(Math.max(minWidth, Math.min(maxWidth, startWidth + (moveEvent.clientX - startX) * direction)))
    const onEnd = () => {
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousUserSelect
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
  }, [explorerWidth, inspectorWidth])

  const zoomIn  = () => setZoom(z => ZOOM_LEVELS[Math.min(ZOOM_LEVELS.indexOf(z) + 1, ZOOM_LEVELS.length - 1)])
  const zoomOut = () => setZoom(z => ZOOM_LEVELS[Math.max(ZOOM_LEVELS.indexOf(z) - 1, 0)])

  const showAlert = useCallback((message, title) => new Promise(resolve => {
    setDialog({ title, message, resolve: () => { setDialog(null); resolve() } })
  }), [])

  const askConfirm = useCallback(options => new Promise(resolve => {
    const answer = value => () => { setDialog(null); resolve(value) }
    setDialog({ ...options, resolve: answer(true), cancel: answer(false) })
  }), [])

  /** Programa un guardado mostrando su estado en la barra superior. */
  const save = useCallback((key, work, delay = 1000) => {
    setSaveStatus('saving')
    scheduleSave(key, async () => {
      try { await work(); setSaveStatus('saved') }
      catch (error) { setSaveStatus(error.message); throw error }
    }, delay)
  }, [])

  // ── Mapa: cambios, deshacer y rehacer ──────────────────────────────────────

  const commitTiles = useCallback(tiles => {
    mapTilesRef_.current = tiles
    setMapTiles(tiles)
    save('map', () => saveMap(projectId, activeMapId, mapConfig, tiles))
  }, [projectId, activeMapId, mapConfig, save])

  const pushHistory = useCallback(() => {
    if (!mapTilesRef_.current) return
    historyRef.current.push(mapTilesRef_.current)
    if (historyRef.current.length > 50) historyRef.current.shift()
    redoRef.current = []
    setCanUndo(true)
    setCanRedo(false)
  }, [])

  const step = useCallback((from, to) => {
    const tiles = from.current.pop()
    if (!tiles) return
    to.current.push(mapTilesRef_.current)
    commitTiles(tiles)
    setCanUndo(historyRef.current.length > 0)
    setCanRedo(redoRef.current.length > 0)
  }, [commitTiles])
  const handleUndo = useCallback(() => step(historyRef, redoRef), [step])
  const handleRedo = useCallback(() => step(redoRef, historyRef), [step])

  // ── Abrir y cerrar ─────────────────────────────────────────────────────────

  /** Guarda lo pendiente antes de cambiar de vista. Devuelve false si algo no se ha podido guardar. */
  const flush = useCallback(async () => {
    try { await flushSaves(); return true }
    catch (error) { await showAlert(error.message, 'NO SE HA PODIDO GUARDAR'); return false }
  }, [showAlert])

  const activateMap = useCallback(async (pid, mapId) => {
    const data = mapId ? await loadMap(pid, mapId) : null
    historyRef.current = []
    redoRef.current = []
    setCanUndo(false)
    setCanRedo(false)
    mapTilesRef_.current = data?.mapTiles ?? null
    setActiveMapId(data?.id ?? null)
    setMapConfig(data && { ...data.config, name: data.name })
    setMapTiles(mapTilesRef_.current)
    setTileset(data?.tileset ?? null)
    setSelectedTile(null)
    setBackgroundTile(null)
    setMapSelection(null)
    setIsMapPasting(false)
    setMapMoveSource(null)
  }, [])

  const showProject = useCallback(async next => {
    setCodeFile(null)
    setMapClipboard(null)
    setSpriteClipboard(null)
    setSpriteLayerClipboard(null)
    setGame(null)
    setLog('')
    setBuildFailed(false)
    setShowRun(false)
    setSaveStatus(null)
    const tabs = next && restoreSpriteTabs(localStorage.getItem(`webtile.spriteTabs.${next.folder}`), next.images.map(image => image.source))
    projectIdRef_.current = next?.folder ?? null
    setProject(next)
    setOpenSpriteIds(tabs?.openSpriteIds ?? [])
    setSelectedSpriteId(tabs?.activeSpriteId ?? null)
    await activateMap(next?.folder, next?.maps[0]?.source)
    if (next) savePreferences({ lastProject: next.folder }).catch(error => console.warn('Preferencias:', error))
  }, [activateMap])

  const openProject = useCallback(async id => {
    setShowLoadModal(false)
    if (!await flush()) return
    try { await showProject(await loadProject(id)) }
    catch (error) { await showAlert(error.message, 'NO SE HA PODIDO ABRIR') }
  }, [flush, showProject, showAlert])

  // Al entrar, el último proyecto abierto.
  useEffect(() => {
    let cancelled = false
    loadPreferences()
      .then(async item => {
        const last = item?.data?.lastProject && await loadProject(item.data.lastProject)
        if (last && !cancelled && !projectIdRef_.current) await showProject(last)
      })
      .catch(error => console.warn('Preferencias:', error))
    return () => { cancelled = true }
  }, [showProject])

  const handleCreateProject = async data => {
    setNewProject({ busy: true })
    try {
      if (!await flush()) { setNewProject({}); return }
      let output = ''
      const { code } = await run('projects', data, text => { output += text })
      if (code !== 0) throw new Error(output.trim().split('\n').at(-1) || 'No se ha podido crear el proyecto')
      await showProject(await loadProject(data.folder))
      setLog(output)
      setNewProject(null)
    } catch (error) { setNewProject({ error: error.message }) }
  }

  const handleCloseProject = async () => { if (await flush()) await showProject(null) }
  const handleDeleteProject = async ({ id, name }) => {
    if (building) { await showAlert('Espera a que termine la compilación.', 'NO SE PUEDE BORRAR'); return false }
    const accepted = await askConfirm({
      title: 'BORRAR PROYECTO', danger: true, confirmLabel: 'Borrar', cancelLabel: 'Cancelar',
      message: `Se borrará «${name}» (${id}) con su código, sprites y mapas. No se puede deshacer.`,
    })
    if (!accepted) return false
    try {
      if (id === projectId) {
        if (!await flush()) return false
        await showProject(null)
      }
      await deleteProject(id)
      return true
    } catch (error) { await showAlert(error.message, 'NO SE HA PODIDO BORRAR'); return false }
  }
  const handleLogout = async () => { if (await flush()) logout() }
  const handleConfigure = async changes => setProject(await configureProject(projectId, changes))

  // ── Vistas: mapa, imagen o código ──────────────────────────────────────────

  const handleSelectSprite = async spriteId => {
    closeDrawers()
    if (!await flush()) return
    setCodeFile(null)
    setOpenSpriteIds(ids => ids.includes(spriteId) ? ids : [...ids, spriteId])
    setSelectedSpriteId(spriteId)
  }

  const handleSelectMap = async mapId => {
    closeDrawers()
    if (!await flush()) return
    setCodeFile(null)
    setSelectedSpriteId(null)
    if (mapId === activeMapId) return
    try { await activateMap(projectId, mapId) } catch (error) { await showAlert(error.message, 'NO SE HA PODIDO ABRIR') }
  }

  const handleSelectCode = async (file, line) => {
    closeDrawers()
    if (!await flush()) return
    setCodeTarget(line ? { line } : null)
    setCodeFile(file)
  }
  const handleCloseCode = async () => { if (await flush()) setCodeFile(null) }

  // ── Volver al original ─────────────────────────────────────────────────────

  const nameOf = source => source?.split('/').pop()
  const restorable = !project ? NONE
    : codeFile ? (GENERATED.test(codeFile) ? NONE : [{ kind: 'code', file: codeFile, name: codeFile }])
    : selectedSpriteId ? [{ kind: 'image', file: selectedSpriteId, name: nameOf(selectedSpriteId) }]
    : activeMapId ? [{ kind: 'map', file: activeMapId, name: nameOf(activeMapId) }, { kind: 'image', file: tileset.source, name: nameOf(tileset.source) }]
    : NONE

  const handleRestore = async ({ kind, file, name }) => {
    const accepted = await askConfirm({
      title: 'RESTAURAR ORIGINAL', danger: true, confirmLabel: 'Restaurar', cancelLabel: 'Cancelar',
      message: `«${name}» volverá a estar como al crear el proyecto. Se pierden tus cambios en este fichero; los demás no se tocan.`,
    })
    if (!accepted || !await flush()) return
    try {
      await restoreOriginal(projectId, kind, file)
      if (kind === 'code') { setCodeTarget(null); setCodeVersion(version => version + 1) }
      if (kind === 'map') await activateMap(projectId, file)
      if (kind === 'image') {
        setSpriteVersions(versions => ({ ...versions, [file]: (versions[file] ?? 0) + 1 }))
        if (file === tileset?.source) setTileset(await loadTileset(projectId, file))
      }
      setSaveStatus('saved')
    } catch (error) { await showAlert(error.message, 'NO SE HA PODIDO RESTAURAR') }
  }

  // El tileset también se puede editar como imagen: al volver al mapa se lee de nuevo.
  const tilesetSource = tileset?.source
  useEffect(() => {
    if (selectedSpriteId || !projectId || !tilesetSource) return
    let cancelled = false
    flushSaves().then(() => loadTileset(projectId, tilesetSource)).then(next => { if (!cancelled) setTileset(next) }, () => {})
    return () => { cancelled = true }
  }, [selectedSpriteId, projectId, tilesetSource])

  const handleCloseSpriteTab = (spriteId) => {
    const nextActive = activeTabAfterClose(openSpriteIds, selectedSpriteId, spriteId)
    setOpenSpriteIds(openSpriteIds.filter(id => id !== spriteId))
    if (selectedSpriteId === spriteId) setSelectedSpriteId(nextActive)
  }

  const handleReorderSpriteTabs = (sourceId, targetId) => setOpenSpriteIds(ids => reorderSpriteTabs(ids, sourceId, targetId))
  const handleCloseOtherSpriteTabs = spriteId => { setOpenSpriteIds([spriteId]); setSelectedSpriteId(spriteId) }
  const handleCloseAllSpriteTabs = () => { setOpenSpriteIds([]); setSelectedSpriteId(null) }

  useEffect(() => {
    const handler = event => {
      if (!selectedSpriteId || !(event.ctrlKey || event.metaKey)) return
      if (event.key === 'Tab') {
        event.preventDefault()
        const index = openSpriteIds.indexOf(selectedSpriteId)
        if (index < 0 || openSpriteIds.length < 2) return
        const offset = event.shiftKey ? -1 : 1
        setSelectedSpriteId(openSpriteIds[(index + offset + openSpriteIds.length) % openSpriteIds.length])
      } else if (event.key.toLowerCase() === 'w') {
        event.preventDefault()
        handleCloseSpriteTab(selectedSpriteId)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [selectedSpriteId, openSpriteIds])

  const handleMapCopy = useCallback(() => {
    const copied = copyMapSelection(mapTilesRef_.current, mapSelection)
    if (!copied) return false
    setMapClipboard(copied)
    return true
  }, [mapSelection])

  const handleMapDeleteSelection = useCallback(() => {
    if (!mapSelection || !mapTilesRef_.current) return
    pushHistory()
    const next = clearMapSelection(mapTilesRef_.current, mapSelection)
    commitTiles(next)
  }, [mapSelection, pushHistory, commitTiles])

  const handleMapCut = useCallback(() => {
    if (!handleMapCopy()) return
    handleMapDeleteSelection()
  }, [handleMapCopy, handleMapDeleteSelection])

  const handleBeginMapPaste = useCallback(() => {
    if (!mapClipboard) return
    setActiveTool('select')
    setMapPasteMode('paste')
    setMapMoveSource(null)
    setIsMapPasting(true)
  }, [mapClipboard])

  const handleBeginMapMove = useCallback(() => {
    const copied = copyMapSelection(mapTilesRef_.current, mapSelection)
    if (!copied || !mapSelection) return
    setMapClipboard(copied)
    setMapMoveSource({ ...mapSelection })
    setMapPasteMode('move')
    setActiveTool('select')
    setIsMapPasting(true)
  }, [mapSelection])

  const handleMapPasteCommit = useCallback((x, y) => {
    if (!mapClipboard || !mapTilesRef_.current) return
    pushHistory()
    const next = mapPasteMode === 'move' && mapMoveSource
      ? moveMapSelection(mapTilesRef_.current, mapMoveSource, mapClipboard, x, y)
      : pasteMapClipboard(mapTilesRef_.current, mapClipboard, x, y)
    commitTiles(next)
    setMapSelection({ x, y, w: Math.min(mapClipboard.w, next[0].length - x), h: Math.min(mapClipboard.h, next.length - y) })
    setIsMapPasting(false)
    setMapPasteMode('paste')
    setMapMoveSource(null)
  }, [mapClipboard, mapPasteMode, mapMoveSource, pushHistory, commitTiles])

  const handleTransformMapSelection = useCallback(operation => {
    if (!mapSelection || !mapTilesRef_.current) return
    const transformed = transformMapSelection(mapTilesRef_.current, mapSelection, operation)
    if (!transformed) {
      showAlert('The transformed selection does not fit inside the map at its current position.', 'TRANSFORM DOES NOT FIT')
      return
    }
    pushHistory()
    commitTiles(transformed.mapTiles)
    setMapSelection(transformed.selection)
  }, [mapSelection, pushHistory, commitTiles, showAlert])

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return
      if (selectedSpriteId || codeFile) return   // el mapa no está a la vista
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); if (mapConfig) { setActiveTool('select'); setMapSelection({ x: 0, y: 0, w: mapConfig.mapW, h: mapConfig.mapH }) }; return }
      if (ctrl && (e.key === 'c' || e.key === 'C')) { e.preventDefault(); handleMapCopy(); return }
      if (ctrl && (e.key === 'x' || e.key === 'X')) { e.preventDefault(); handleMapCut(); return }
      if (ctrl && (e.key === 'v' || e.key === 'V')) { e.preventDefault(); handleBeginMapPaste(); return }
      if (e.key === 'Delete' || e.key === 'Backspace') { if (mapSelection) { e.preventDefault(); handleMapDeleteSelection() }; return }
      if (e.key === 'Escape') {
        e.preventDefault()
        setIsMapPasting(false)
        setMapPasteMode('paste')
        setMapMoveSource(null)
        setMapSelection(null)
        setActiveTool(tool => tool === 'select' ? 'stamp' : tool)
        return
      }
      if (e.key === 's' || e.key === 'S') setActiveTool('stamp')
      if (e.key === 'f' || e.key === 'F') setActiveTool('fill')
      if (e.key === 'e' || e.key === 'E') setActiveTool('eraser')
      if (e.key === 'v' || e.key === 'V') setActiveTool('select')
      if (e.key === 'd' || e.key === 'D') setMapConfig(c => c ? { ...c, doubleWidth: !c.doubleWidth } : c)
      if (e.key === 'n' || e.key === 'N') setShowTileIds(value => !value)
      if (e.key === 'g' || e.key === 'G') setMapGridSettings(settings => ({ ...settings, visible: !settings.visible }))
      if (e.key === 'x' || e.key === 'X') {
        setSelectedTile(backgroundTile)
        setBackgroundTile(selectedTile)
      }
      if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey) && e.shiftKey) { e.preventDefault(); handleRedo(); return }
      if ((e.key === 'y' || e.key === 'Y') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); handleRedo(); return }
      if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); handleUndo() }
      if ((e.key === '+' || e.key === '=') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); zoomIn() }
      if (e.key === '-' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); zoomOut() }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [handleUndo, handleRedo, selectedTile, backgroundTile, selectedSpriteId, codeFile, mapConfig, mapSelection, isMapPasting, handleMapCopy, handleMapCut, handleBeginMapPaste, handleMapDeleteSelection])

  const handleEditTile = canvas => {
    const next = { ...tileset, canvas, url: canvas.toDataURL() }
    setTileset(next)
    save('tileset', async () => {
      await saveTileset(projectId, next)
      setSpriteVersions(versions => ({ ...versions, [next.source]: (versions[next.source] ?? 0) + 1 }))
    })
  }

  // ── Compilar y ejecutar ────────────────────────────────────────────────────

  const handleRun = async () => {
    if (!projectId || building) return
    setBuilding(true)
    setBuildFailed(false)
    setLog('')
    closeDrawers()
    if (!showRun) setInspectorCollapsed(true)   // sitio para la pantalla del CPC
    setShowRun(true)
    try {
      await flushSaves()
      const result = await run(`projects/${projectId}/build`, {}, text => setLog(current => current + text))
      if (projectIdRef_.current !== projectId) return
      if (result.code === 0) setGame(result)
      else setBuildFailed(true)
    } catch (error) {
      setLog(current => `${current}\n${error.message}\n`)
      setBuildFailed(true)
    } finally { setBuilding(false) }
  }
  const handleRunRef = useRef(handleRun)
  handleRunRef.current = handleRun
  useEffect(() => {
    const onKey = event => { if (event.key === 'F9') { event.preventDefault(); handleRunRef.current() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ── Descargas ──────────────────────────────────────────────────────────────

  const handleExportTmx = () => downloadText(`${mapConfig.name}.tmx`, buildTMX(mapConfig, mapTiles, tileset))
  const handleExportTileset = () => {
    const link = document.createElement('a')
    link.href = tileset.canvas.toDataURL('image/png')
    link.download = 'tileset.png'
    link.click()
  }

  const handlePaintCell = useCallback((col, row, tile) => {
    const current = mapTilesRef_.current
    if (!current) return
    const existing = current[row][col]
    if (tile === null ? existing === null : existing?.idx === tile.idx) return
    pushHistory()
    const next = current.map(r => [...r])
    next[row][col] = tile
    commitTiles(next)
  }, [pushHistory, commitTiles])

  const handlePaintCells = useCallback((cells, tile) => {
    const current = mapTilesRef_.current
    if (!current || !cells.length) return
    const validCells = cells.filter(({ col, row }) => row >= 0 && row < current.length && col >= 0 && col < current[row].length)
    if (!validCells.some(({ col, row }) => current[row][col]?.idx !== tile?.idx)) return
    pushHistory()
    const next = current.map(row => [...row])
    for (const { col, row } of validCells) next[row][col] = tile
    commitTiles(next)
  }, [pushHistory, commitTiles])

  const handleFillCells = useCallback((cells, tile) => {
    if (!cells.length || !mapTilesRef_.current) return
    pushHistory()
    const next = mapTilesRef_.current.map(r => [...r])
    for (const { col, row } of cells) next[row][col] = tile
    commitTiles(next)
  }, [pushHistory, commitTiles])

  // ── Render ─────────────────────────────────────────────────────────────────

  const status = saveStatus === 'saving' ? 'Guardando…' : saveStatus === 'saved' ? 'Guardado' : saveStatus

  return (
    <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column' }}>
      <div className="tile-bg" />

      <header className="studio-topbar ide-topbar">
        <button className="btn-ghost ide-drawer-toggle" title="Explorador" aria-expanded={!explorerCollapsed}
          onClick={() => { setInspectorCollapsed(true); setExplorerCollapsed(v => !v) }}>☰</button>
        <span className="studio-logo ide-logo">CPC-IDE</span>
        <span className="studio-version ide-version">v{packageJson.version}</span>
        <TopNav
          project={project} hasMap={!!mapConfig}
          restorable={restorable} onRestore={handleRestore}
          onNew={() => setNewProject({})} onLoad={() => setShowLoadModal(true)} onClose={handleCloseProject}
          onExportTmx={handleExportTmx} onExportTileset={handleExportTileset}
        />
        <button className="btn-pixel ide-play" title="Compilar y ejecutar [F9]" disabled={!project || building} onClick={handleRun}>
          {building ? '…' : '▶'}<span>{building ? 'Compilando' : 'Ejecutar'}</span>
        </button>
        <div className="ide-status" role="status">
          {status && <span className={['saving', 'saved'].includes(saveStatus) ? '' : 'error'}>{status}</span>}
        </div>
        <span className="studio-account-name ide-user">{user.displayName || user.email}</span>
        {project && !codeFile && !selectedSpriteId && (
          <button className="btn-ghost ide-drawer-toggle" title="Tiles y propiedades" aria-expanded={!inspectorCollapsed}
            onClick={() => { setExplorerCollapsed(true); setInspectorCollapsed(v => !v) }}>▦</button>
        )}
        <button className="btn-ghost ide-logout" onClick={handleLogout}>Salir</button>
      </header>

      <div className="studio-body">
        {!(explorerCollapsed && inspectorCollapsed) && <div className="ide-backdrop" onClick={closeDrawers} />}
        <StudioExplorer
          collapsed={explorerCollapsed}
          onToggle={() => setExplorerCollapsed(v => !v)}
          width={explorerWidth}
          onResizeStart={event => startPanelResize(event, 'explorer')}
          project={project} maps={maps} sprites={sprites}
          activeMapId={selectedSpriteId || codeFile ? null : activeMapId}
          selectedSpriteId={codeFile ? null : selectedSpriteId}
          codeFile={codeFile}
          onSelectMap={handleSelectMap} onSelectSprite={handleSelectSprite} onSelectCode={file => handleSelectCode(file)}
        />

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {!project && (
            <Welcome title="CPC-IDE">
              <p>Crea un juego de Amstrad CPC o sigue con uno que ya tengas.</p>
              <div className="ide-actions">
                <button className="btn-pixel" onClick={() => setNewProject({})}>Nuevo proyecto</button>
                <button className="btn-ghost" onClick={() => setShowLoadModal(true)}>Abrir proyecto</button>
              </div>
            </Welcome>
          )}
          {codeFile && <CodeView key={`${codeFile}:${codeVersion}`} projectId={projectId} file={codeFile} target={codeTarget} onSave={save} onClose={handleCloseCode} />}
          {project && !codeFile && selectedSpriteId && (
            <SpriteTabs
              sprites={sprites}
              openSpriteIds={openSpriteIds}
              activeSpriteId={selectedSpriteId}
              onSelect={handleSelectSprite}
              onClose={handleCloseSpriteTab}
              onReorder={handleReorderSpriteTabs}
              onCloseOthers={handleCloseOtherSpriteTabs}
              onCloseAll={handleCloseAllSpriteTabs}
            />
          )}
          {project && selectedSpriteId && (
            <div className="sprite-editor-stack" hidden={!!codeFile} style={codeFile ? { display: 'none' } : undefined}>
              {openSpriteIds.map(spriteId => (
                <div key={`${spriteId}:${spriteVersions[spriteId] ?? 0}`} className={`sprite-editor-instance${spriteId === selectedSpriteId ? ' active' : ''}`}>
                  <SpriteEditor
                    projectId={projectId}
                    spriteId={spriteId}
                    activeEditor={spriteId === selectedSpriteId && !codeFile}
                    sharedClipboard={spriteClipboard}
                    setSharedClipboard={setSpriteClipboard}
                    sharedLayerClipboard={spriteLayerClipboard}
                    setSharedLayerClipboard={setSpriteLayerClipboard}
                    onSave={save}
                  />
                </div>
              ))}
            </div>
          )}
          {project && !codeFile && !selectedSpriteId && !mapConfig && (
            <Welcome title="SIN MAPA"><p>Este proyecto no tiene mapas. Elige un fichero en el explorador.</p></Welcome>
          )}
          {project && !codeFile && !selectedSpriteId && mapConfig && (
            <>
              <Toolbar
                activeTool={activeTool} onSelectTool={setActiveTool}
                zoom={zoom} onZoomIn={zoomIn} onZoomOut={zoomOut}
                canUndo={canUndo} onUndo={handleUndo}
                canRedo={canRedo} onRedo={handleRedo}
                doubleWidth={mapConfig.doubleWidth}
                onToggleDoubleWidth={() => setMapConfig(c => ({ ...c, doubleWidth: !c.doubleWidth }))}
                showGrid={mapGridSettings.visible}
                onToggleGrid={() => setMapGridSettings(settings => ({ ...settings, visible: !settings.visible }))}
                onOpenGridSettings={() => setShowMapGridSettings(true)}
                showTileIds={showTileIds}
                onToggleTileIds={() => setShowTileIds(value => !value)}
                tileset={tileset} tileW={mapConfig.tileW} tileH={mapConfig.tileH}
                foregroundTile={selectedTile}
                backgroundTile={backgroundTile}
                onSwapPaintTiles={() => { setSelectedTile(backgroundTile); setBackgroundTile(selectedTile) }}
                hasMapSelection={Boolean(mapSelection)}
                hasMapClipboard={Boolean(mapClipboard)}
                onSelectAll={() => setMapSelection({ x: 0, y: 0, w: mapConfig.mapW, h: mapConfig.mapH })}
                onCopySelection={handleMapCopy}
                onCutSelection={handleMapCut}
                onPasteSelection={handleBeginMapPaste}
                onDeleteSelection={handleMapDeleteSelection}
                onMoveSelection={handleBeginMapMove}
                onTransformSelection={handleTransformMapSelection}
              />
              <TilemapGrid
                key={activeMapId}
                {...mapConfig}
                activeTool={activeTool}
                zoom={zoom} onZoomChange={setZoom}
                showTileIds={showTileIds}
                gridSettings={mapGridSettings}
                tileset={tileset} selectedTile={selectedTile} backgroundTile={backgroundTile}
                mapTiles={mapTiles} onPaintCell={handlePaintCell} onPaintCells={handlePaintCells} onFillCells={handleFillCells}
                onPickTile={(tile, slot) => {
                  if (slot === 'background') setBackgroundTile(tile)
                  else { setSelectedTile(tile); setBackgroundTile(current => current ?? tile) }
                  setActiveTool('stamp')
                }}
                selection={mapSelection}
                onSelectionChange={selection => { setMapSelection(selection); setIsMapPasting(false); setMapPasteMode('paste'); setMapMoveSource(null) }}
                clipboard={mapClipboard}
                isPasting={isMapPasting}
                onPasteCommit={handleMapPasteCommit}
                entryPositions={NONE} spawns={NONE} entities={NONE}
              />
            </>
          )}
        </div>

        {project && !codeFile && !selectedSpriteId && (
          <Inspector
            collapsed={inspectorCollapsed}
            onToggle={() => setInspectorCollapsed(v => !v)}
            width={inspectorWidth}
            onResizeStart={event => startPanelResize(event, 'inspector')}
            tab={mapConfig ? inspectorTab : 'project'}
            onTabChange={setInspectorTab}
            project={project}
            onConfigure={handleConfigure}
            sidebar={{
              project: mapConfig, mapTiles, tileset, selectedTile, backgroundTile,
              onSelectTile: tile => { setSelectedTile(tile); setBackgroundTile(current => current ?? tile) },
              onSelectBackgroundTile: setBackgroundTile, onEditTile: handleEditTile,
            }}
          />
        )}

        {showRun && <RunPanel game={game} log={log} busy={building} failed={buildFailed} files={project?.code ?? NONE}
          onOpenCode={(file, line) => { if (RUN_COVERS.matches) setShowRun(false); handleSelectCode(file, line) }}
          onClose={() => { setShowRun(false); setGame(null) }} />}
      </div>

      {newProject && <NewProjectModal {...newProject} onConfirm={handleCreateProject} onCancel={() => setNewProject(null)} />}
      {showLoadModal && <LoadProjectModal onLoad={openProject} onDelete={handleDeleteProject} onCancel={() => setShowLoadModal(false)} />}
      {showMapGridSettings && (
        <MapGridSettingsModal
          settings={mapGridSettings}
          onApply={settings => { setMapGridSettings(settings); setShowMapGridSettings(false) }}
          onCancel={() => setShowMapGridSettings(false)}
        />
      )}
      {dialog && <ConfirmDialog {...dialog} onConfirm={dialog.resolve} onCancel={dialog.cancel} />}
    </div>
  )
}
