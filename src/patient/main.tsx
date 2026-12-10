import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/600.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-sans-kr/400.css'
import '@fontsource/ibm-plex-sans-kr/600.css'
import '@fontsource/ibm-plex-sans-thai/400.css'
import '@fontsource/ibm-plex-sans-thai/600.css'
import '@fontsource/noto-sans-sc/400.css'
import '@fontsource/noto-sans-sc/600.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PatientApp } from './PatientApp.tsx'
import '../styles/tokens.css'
import './patient.css'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('루트 요소(#root)를 찾을 수 없습니다')
}

createRoot(rootElement).render(
  <StrictMode>
    <PatientApp />
  </StrictMode>,
)
