import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  build: {
    // 글꼴(.woff2·.woff)은 인라인하지 않고 파일로 내보낸다. 그 밖의 자산은 기본 규칙(undefined)을 따른다
    assetsInlineLimit: (filePath) => (/\.woff2?$/.test(filePath) ? false : undefined),
  },
})
