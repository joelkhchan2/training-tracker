import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import App from './App.tsx'
import { initPrefs } from './features/settings/usePrefs'
import { migrateLegacyHomeSession } from './features/homeWorkout/migrateLegacyHomeSession'

initPrefs()
migrateLegacyHomeSession()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
