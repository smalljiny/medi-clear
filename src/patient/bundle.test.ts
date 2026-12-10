// 환자 화면 번들 범위: 환자 진입점은 QR을 만들지 않으므로 QR 인코더(qrcode)를 끌어오는 모듈을 import하지 않는다
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('환자 화면 번들', () => {
  it('boot.ts는 해시 풀기 전용 모듈(qrDecode.ts)만 import한다', () => {
    const boot = read('./boot.ts')
    expect(boot).toContain("from '../booklet/qrDecode.ts'")
    expect(boot).not.toContain("from '../booklet/qr.ts'")
  })

  it('qrDecode.ts는 qrcode를 import하지 않는다', () => {
    expect(read('../booklet/qrDecode.ts')).not.toMatch(/from 'qrcode'/)
  })
})
