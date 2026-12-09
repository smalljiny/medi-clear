import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App.tsx'
import './styles/tokens.css'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('루트 요소(#root)를 찾을 수 없습니다')
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
