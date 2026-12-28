import { createContext, useContext, useEffect, useState } from 'react'
import { initSession, logout as endSession } from '../services/api'
import LoginPage from '../pages/LoginPage'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)

  useEffect(() => {
    let cancelled = false
    initSession()
      .catch(error => ({ user: null, error: `No se puede conectar: ${error.message}` }))
      .then(result => { if (!cancelled) setSession(result) })
    return () => { cancelled = true }
  }, [])

  const logout = () => { endSession(); setSession({ user: null, error: null }) }

  if (!session) return null
  if (!session.user) return <LoginPage error={session.error} />
  return <AuthContext.Provider value={{ user: session.user, logout }}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
