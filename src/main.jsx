import { createRoot } from 'react-dom/client'
import { AuthProvider } from './contexts/AuthContext'
import HomePage from './pages/HomePage'
import './styles/global.css'
import './styles/ide.css'

// Sin StrictMode: en desarrollo repetiría el canje del código de login, que solo vale una vez.
createRoot(document.getElementById('root')).render(<AuthProvider><HomePage /></AuthProvider>)
