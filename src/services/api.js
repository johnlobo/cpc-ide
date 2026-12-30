// Cliente del servidor del IDE y sesión de LoboBase (mismo flujo de login que sprechen).
import PocketBase from 'pocketbase'

let pb = null
const RETURN_URL = location.origin + location.pathname

export async function initSession() {
  pb = new PocketBase((await (await fetch('api/config')).json()).pbUrl)
  const error = await completeLogin()
  if (pb.authStore.isValid) {
    try { await pb.collection('users').authRefresh() } catch { pb.authStore.clear() }
  }
  return { user: currentUser(), error }
}

export function currentUser() {
  const record = pb.authStore.isValid ? pb.authStore.record : null
  return record && { uid: record.id, email: record.email, displayName: record.name }
}

export async function login() {
  const methods = await pb.collection('users').listAuthMethods()
  const provider = methods.oauth2?.providers?.find(p => p.name === 'oidc')
  if (!provider) throw new Error('El login no está disponible')
  sessionStorage.setItem('oidc', JSON.stringify({ state: provider.state, verifier: provider.codeVerifier }))
  location.assign(provider.authURL + encodeURIComponent(RETURN_URL))
}

async function completeLogin() {
  const query = new URLSearchParams(location.search)
  if (!query.has('code') && !query.has('error')) return null
  const saved = JSON.parse(sessionStorage.getItem('oidc') || 'null')
  sessionStorage.removeItem('oidc')
  history.replaceState(null, '', location.pathname)
  try {
    if (query.has('error')) throw new Error(query.get('error_description') || query.get('error'))
    if (!saved || saved.state !== query.get('state')) throw new Error('Respuesta de login no válida, inténtalo de nuevo')
    await pb.collection('users').authWithOAuth2Code('oidc', query.get('code'), saved.verifier, RETURN_URL)
    return null
  } catch (error) {
    return error.message
  }
}

export function logout() {
  pb.authStore.clear()
}

async function request(method, path, body) {
  const res = await fetch(`api/${path}`, {
    method,
    headers: { authorization: pb.authStore.token, ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Error ${res.status}`)
  return res
}

export const get = async path => (await request('GET', path)).json()
export const put = async (path, body) => (await request('PUT', path, body)).json()
export const del = async path => (await request('DELETE', path)).json()
export const post = async (path, body) => (await request('POST', path, body)).json()

/** Órdenes de `glasnost`: pasa la salida a `onLog` según llega y devuelve el resultado final. */
export async function run(path, body, onLog) {
  const reader = (await request('POST', path, body)).body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) throw new Error('Se ha cortado la conexión con el servidor')
    const lines = (pending + value).split('\n')
    pending = lines.pop()
    for (const line of lines) {
      const message = JSON.parse(line)
      if (message.done) return message
      onLog(message.log)
    }
  }
}

// ── Preferencias del usuario (colección `preferences`) ──────────────────────

const preferences = () => pb.collection('preferences')

export async function loadPreferences() {
  return (await preferences().getList(1, 1)).items[0] ?? null
}

export async function savePreferences(data) {
  const current = await loadPreferences()
  if (current) await preferences().update(current.id, { data })
  else await preferences().create({ owner: pb.authStore.record.id, data })
}
