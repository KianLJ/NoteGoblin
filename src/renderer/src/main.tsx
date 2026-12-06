import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './ErrorBoundary'
import { applyFont, applyFontScale, getStoredFontId, getStoredFontScale, initTheme } from './theme'
import './styles/global.css'
import './styles/primitives.css'
import './features/canvas/canvas.css'
import './styles/touch.css'
import { installLongPressMenu } from './ui/longPressMenu'

initTheme()
installLongPressMenu()
applyFont(getStoredFontId())
applyFontScale(getStoredFontScale())

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
)
