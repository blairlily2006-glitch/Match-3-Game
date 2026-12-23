import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router-dom'
import { AppRoutes } from './app/routes'
import { takeInvite } from './data/remote'
import '@fontsource-variable/fredoka'
import '@fontsource-variable/nunito'
import './styles.css'

takeInvite()
const Router = import.meta.env.BASE_URL === '/' ? BrowserRouter : HashRouter

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Router>
      <AppRoutes />
    </Router>
  </StrictMode>,
)
