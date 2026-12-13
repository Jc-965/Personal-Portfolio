import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './App.css'
import { bootstrapNativeCursorSuppression } from './utils/nativeCursor'

bootstrapNativeCursorSuppression()

// index.html loads the webfonts stylesheet with media="print" so it never
// blocks first paint. It is switched on here because the CSP rules out an
// inline onload handler.
document.getElementById('webfonts')?.setAttribute('media', 'all')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
