// pdfjs-dist의 CMap·표준 글꼴을 앱과 같은 출처에서 내주는 Vite 플러그인.
// 빌드 때는 `<outDir>/pdfjs/{cmaps,standard_fonts}/`로 복사하고, 개발 서버에서는 node_modules에서 바로 내준다.
// src/prescription/pdf.ts의 buildPdfDocumentParams가 `<base>pdfjs/...` 경로를 쓴다
// Node 내장 타입 제거로도 읽히도록 지울 수 있는 문법만 쓴다

import { cpSync, createReadStream, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, normalize, resolve, sep } from 'node:path'
import type { Plugin, ResolvedConfig } from 'vite'

export const PDFJS_URL_DIR = 'pdfjs'
export const PDFJS_ASSET_DIRS = ['cmaps', 'standard_fonts'] as const

// 미들웨어가 받은 경로(`/cmaps/x.bcmap`)를 패키지 안 파일 경로로 바꾼다. 허용 폴더 밖이면 undefined
export function resolvePdfjsAsset(pkgDir: string, url: string): string | undefined {
  let pathname: string
  try {
    pathname = decodeURIComponent(url.split('?')[0] ?? '')
  } catch {
    return undefined
  }
  const relative = normalize(pathname).replace(/^[/\\]+/, '')
  const [dir, ...rest] = relative.split(/[/\\]/)
  const allowed: readonly string[] = PDFJS_ASSET_DIRS
  if (dir === undefined || !allowed.includes(dir) || rest.join('') === '') return undefined
  const resolved = join(pkgDir, relative)
  return resolved.startsWith(join(pkgDir, dir) + sep) ? resolved : undefined
}

function pdfjsPackageDir(): string {
  const require = createRequire(import.meta.url)
  return dirname(require.resolve('pdfjs-dist/package.json'))
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.ttf': 'font/ttf',
}

export function pdfjsAssetsPlugin(): Plugin {
  let config: ResolvedConfig | undefined
  return {
    name: 'medi-clear:pdfjs-assets',
    configResolved(resolved) {
      config = resolved
    },
    configureServer(server) {
      const pkgDir = pdfjsPackageDir()
      server.middlewares.use(`${server.config.base}${PDFJS_URL_DIR}`, (req, res, next) => {
        const file = resolvePdfjsAsset(pkgDir, req.url ?? '')
        if (file === undefined || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
          next()
          return
        }
        const ext = file.slice(file.lastIndexOf('.'))
        res.setHeader('Content-Type', CONTENT_TYPES[ext] ?? 'application/octet-stream')
        createReadStream(file).pipe(res)
      })
    },
    writeBundle() {
      if (config === undefined) return
      const pkgDir = pdfjsPackageDir()
      const outDir = resolve(config.root, config.build.outDir, PDFJS_URL_DIR)
      for (const dir of PDFJS_ASSET_DIRS) {
        cpSync(join(pkgDir, dir), join(outDir, dir), { recursive: true })
      }
    },
  }
}
