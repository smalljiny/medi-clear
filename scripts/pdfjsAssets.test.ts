import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PDFJS_ASSET_DIRS, PDFJS_URL_DIR, resolvePdfjsAsset } from './pdfjsAssets.ts'

const pkgDir = join('/repo', 'node_modules', 'pdfjs-dist')

describe('resolvePdfjsAsset', () => {
  it('출력 폴더 이름과 복사할 폴더 목록', () => {
    expect(PDFJS_URL_DIR).toBe('pdfjs')
    expect(PDFJS_ASSET_DIRS).toEqual(['cmaps', 'standard_fonts'])
  })

  it.each([
    ['/cmaps/UniKS-UCS2-H.bcmap', join(pkgDir, 'cmaps', 'UniKS-UCS2-H.bcmap')],
    ['/standard_fonts/FoxitSans.pfb', join(pkgDir, 'standard_fonts', 'FoxitSans.pfb')],
    ['/cmaps/Adobe-Korea1-UCS2.bcmap?v=1', join(pkgDir, 'cmaps', 'Adobe-Korea1-UCS2.bcmap')],
  ])('%s → 패키지 안 파일', (url, expected) => {
    expect(resolvePdfjsAsset(pkgDir, url)).toBe(expected)
  })

  it.each([
    ['허용 폴더 밖', '/build/pdf.mjs'],
    ['상위 폴더로 나가기', '/cmaps/../package.json'],
    ['인코딩한 상위 폴더', '/cmaps/%2e%2e/package.json'],
    ['폴더 자체', '/cmaps/'],
    ['잘못된 인코딩', '/cmaps/%E0%A4%A'],
  ])('%s → undefined', (_label, url) => {
    expect(resolvePdfjsAsset(pkgDir, url)).toBeUndefined()
  })
})
