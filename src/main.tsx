import '@fontsource/caveat/500.css'
import '@fontsource/doto/700.css'
import '@fontsource/doto/900.css'
import '@fontsource/space-mono/400.css'
import '@fontsource/space-mono/700.css'
import '@fontsource-variable/google-sans-flex/index.css'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/lora/400.css'
import '@fontsource/lora/600.css'
import '@fontsource/merriweather/400.css'
import '@fontsource/merriweather/700.css'
import '@fontsource/nunito/400.css'
import '@fontsource/nunito/700.css'
import '@fontsource/playfair-display/400.css'
import '@fontsource/playfair-display/700.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { FloatingNote } from './ui/FloatingNote'
import { QuickTaskWindow } from './ui/QuickTask'
import './styles/app.css'
import './styles/editor.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {location.hash === '#float' ? <FloatingNote /> : location.hash === '#task' ? <QuickTaskWindow /> : <App />}
  </StrictMode>
)
