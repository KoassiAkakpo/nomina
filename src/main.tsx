import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Dans l'application installée seulement : la condition vaut `false` dans la web app, et ce module n'y est pas.
if (import.meta.env.TAURI_ENV_PLATFORM) void import('./platform/tauri').then((m) => m.setupTauri())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
