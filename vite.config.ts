import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { pdfjsAssetsPlugin } from './scripts/pdfjsAssets.ts'
import { pwaOptions } from './scripts/pwaOptions.ts'

export default defineConfig({
  // pdfjsAssetsPlugin: 한글 CID 글꼴 PDF를 읽기 위한 CMap·표준 글꼴을 `<base>pdfjs/`로 내준다
  // VitePWA: 환자 화면(/p/)을 오프라인에서 다시 열기 위한 Service Worker(dist/sw.js)를 만든다
  plugins: [react(), pdfjsAssetsPlugin(), VitePWA(pwaOptions)],
  build: {
    // 글꼴(.woff2·.woff)은 인라인하지 않고 파일로 내보낸다. 그 밖의 자산은 기본 규칙(undefined)을 따른다
    assetsInlineLimit: (filePath) => (/\.woff2?$/.test(filePath) ? false : undefined),
    // 다중 페이지: 의료진 앱(/)과 환자 화면(/p/)
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        patient: fileURLToPath(new URL('./p/index.html', import.meta.url)),
      },
    },
  },
})
