import { useState } from 'react'
import PixelHeading from '../components/PixelHeading'
import { login } from '../services/api'

export default function LoginPage({ error: initialError }) {
  const [error, setError] = useState(initialError)
  const [busy, setBusy] = useState(false)

  const enter = async () => {
    setBusy(true)
    setError(null)
    try { await login() } catch (e) { setError(e.message); setBusy(false) }
  }

  return (
    <div className="ide-center">
      <div className="pixel-panel ide-dialog">
        <PixelHeading>CPC-IDE</PixelHeading>
        <p>Crea juegos de Amstrad CPC sin usar la consola.</p>
        {error && <div className="msg-error" role="alert">{error}</div>}
        <button className="btn-pixel" disabled={busy} onClick={enter}>Entrar</button>
      </div>
    </div>
  )
}
