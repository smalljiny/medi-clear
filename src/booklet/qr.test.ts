// QR 주소 압축·풀기(encodeQr·decodePayload) 테스트
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string'
import * as qrcode from 'qrcode'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { confirmAll, withInput } from '../../fixtures/booklet/confirmAll.ts'
import { CLEAN_IDS, loadClean } from '../../fixtures/examples/checkFixtures.ts'
import { type BookletPayload, toPayload } from './payload.ts'
import { decodePayload, encodeQr, MAX_MEDS, MAX_URL_BYTES } from './qr.ts'

// qrcode.toString만 감시할 수 있게 실제 구현을 감싼다(기본 동작은 실제 구현 그대로)
vi.mock('qrcode', async (importOriginal) => {
  const actual = await importOriginal<typeof import('qrcode')>()
  return { ...actual, toString: vi.fn(actual.toString) }
})

const ORIGIN = 'https://example.org'

afterEach(() => {
  // 테스트 사이에 mock 상태를 나누지 않는다(실제 구현으로 되돌린다)
  vi.mocked(qrcode.toString).mockReset()
})

function examplePayload(id: string): BookletPayload {
  return toPayload(confirmAll(loadClean(id)))
}

function urlBytes(url: string): number {
  return new TextEncoder().encode(url).length
}

// URL의 `#` 뒤
function hashOf(url: string): string {
  return url.slice(url.indexOf('#') + 1)
}

// 압축이 잘 안 되는 결정적 문자열(선형 합동 생성기로 고른 영문·숫자). 한 번 만들고 앞부분을 잘라 쓴다
const NOISY = (() => {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  const out: string[] = []
  let seed = 12345
  for (let i = 0; i < 4000; i += 1) {
    seed = (seed * 1103515245 + 12345) % 2147483648
    out.push(chars[seed % chars.length] ?? 'a')
  }
  return out.join('')
})()

function noisyText(length: number): string {
  return NOISY.slice(0, length)
}

// 기본 페이로드의 todo 항목 끝에 긴 자유 문장 하나를 더한 새 페이로드
function withLongSentence(base: BookletPayload, text: string): BookletPayload {
  return {
    ...base,
    sections: [...base.sections, { section: 'todo', items: [{ k: 'f', text, ai: false }] }],
  }
}

// 주어진 origin으로 encodeQr가 만들 주소의 바이트 수(QR 생성 없이 계산)
function predictedBytes(payload: BookletPayload, origin: string): number {
  return urlBytes(`${origin}/p/#${compressToEncodedURIComponent(JSON.stringify(payload))}`)
}

// 주소가 정확히 target 바이트가 되는 페이로드·origin.
// 압축 길이는 한 글자에 1~3바이트씩 뛰므로, 긴 자유 문장 길이를 이분 탐색해 target 바로 아래까지 채우고
// 남은 몇 바이트는 origin 호스트 이름 앞에 글자를 더해(1글자 = 1바이트) 정확히 맞춘다
function boundaryCase(
  base: BookletPayload,
  target: number,
): { payload: BookletPayload; origin: string } {
  const bytesAt = (n: number) => predictedBytes(withLongSentence(base, noisyText(n)), ORIGIN)
  let low = 0
  let high = 4000
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2)
    if (bytesAt(mid) <= target - 4) low = mid
    else high = mid
  }
  const payload = withLongSentence(base, noisyText(low))
  const origin = `https://${'q'.repeat(target - bytesAt(low))}example.org`
  return { payload, origin }
}

describe('encodeQr·decodePayload 왕복', () => {
  it('ex01~ex10: 주소의 # 뒤를 풀면 원래 페이로드가 되고, 주소 바이트 수를 기록한다', async () => {
    const table: Record<string, number> = {}
    for (const id of CLEAN_IDS) {
      const payload = examplePayload(id)
      const result = await encodeQr(payload, ORIGIN)
      if (!result.ok) throw new Error(`${id}: ${result.reason}`)
      expect(result.url.startsWith(`${ORIGIN}/p/#`)).toBe(true)
      expect(result.svg).toContain('<svg')
      expect(decodePayload(hashOf(result.url))).toEqual({ ok: true, payload })
      table[id] = urlBytes(result.url)
    }
    expect(Object.keys(table)).toHaveLength(10)
    await expect(`${JSON.stringify(table, null, 2)}\n`).toMatchFileSnapshot(
      './__snapshots__/url-bytes.json',
    )
  })

  it('환자 이름을 넣은 상태라도 압축 문자열·풀어 낸 JSON 어디에도 이름이 없다', async () => {
    const name = '홍길동테스트'
    const state = withInput(confirmAll(loadClean('ex01')), { patientName: name })
    const result = await encodeQr(toPayload(state), ORIGIN)
    if (!result.ok) throw new Error(result.reason)
    const hash = hashOf(result.url)
    const json = decompressFromEncodedURIComponent(hash)
    expect(json).toBe(JSON.stringify(toPayload(state)))
    expect(json).not.toContain(name)
    expect(json).not.toContain('patientName')
    expect(hash).not.toContain(name)
    expect(hash).not.toContain(encodeURIComponent(name))
  })
})

describe('encodeQr: 상한', () => {
  const base = examplePayload('ex01')
  const firstMed = base.meds[0]
  if (firstMed === undefined) throw new Error('ex01 has no meds')
  const withMeds = (count: number): BookletPayload => ({
    ...base,
    meds: Array.from({ length: count }, () => firstMed),
  })

  it('상한 상수: 약 7개·주소 2,331바이트', () => {
    expect(MAX_MEDS).toBe(7)
    expect(MAX_URL_BYTES).toBe(2331)
  })

  it('약 7개는 통과한다', async () => {
    const result = await encodeQr(withMeds(7), ORIGIN)
    expect(result.ok).toBe(true)
  })

  it('약 8개는 tooManyMeds', async () => {
    expect(await encodeQr(withMeds(8), ORIGIN)).toEqual({ ok: false, reason: 'tooManyMeds' })
  })

  it('주소가 정확히 2,331바이트면 통과한다', async () => {
    const { payload, origin } = boundaryCase(base, 2331)
    expect(payload.sections.at(-1)?.items[0]).toMatchObject({ k: 'f' })
    const result = await encodeQr(payload, origin)
    if (!result.ok) throw new Error(result.reason)
    expect(urlBytes(result.url)).toBe(2331)
    expect(result.svg).toContain('<svg')
    expect(decodePayload(hashOf(result.url))).toEqual({ ok: true, payload })
  })

  it('주소가 2,332바이트면 tooLong이고 QR을 만들지 않는다', async () => {
    const { payload, origin } = boundaryCase(base, 2332)
    expect(predictedBytes(payload, origin)).toBe(2332)
    expect(await encodeQr(payload, origin)).toEqual({ ok: false, reason: 'tooLong' })
    expect(qrcode.toString).not.toHaveBeenCalled()
  })

  it('qrcode가 오류를 내면 qrError', async () => {
    vi.mocked(qrcode.toString).mockImplementationOnce(() => Promise.reject(new Error('boom')))
    expect(await encodeQr(base, ORIGIN)).toEqual({ ok: false, reason: 'qrError' })
  })

  it('qrcode를 레벨 M의 SVG로 부른다', async () => {
    const result = await encodeQr(base, ORIGIN)
    if (!result.ok) throw new Error(result.reason)
    expect(qrcode.toString).toHaveBeenCalledWith(
      result.url,
      expect.objectContaining({ type: 'svg', errorCorrectionLevel: 'M' }),
    )
  })
})

describe('decodePayload: 오류', () => {
  const payload = examplePayload('ex01')
  const compressJson = (value: unknown) => compressToEncodedURIComponent(JSON.stringify(value))

  it.each(['', '#'])('#이 있든 없든 정상 해시를 푼다 (앞에 %j)', (prefix) => {
    expect(decodePayload(`${prefix}${compressJson(payload)}`)).toEqual({ ok: true, payload })
  })

  it.each(['', '#', '%%%%', '#%%%%'])('빈 문자열·깨진 문자열은 decompress (%j)', (hash) => {
    expect(decodePayload(hash)).toEqual({ ok: false, reason: 'decompress' })
  })

  // 위조 링크의 거대한 해시를 동기로 풀면 환자 탭이 멈출 수 있다: QR 주소 상한보다 긴 해시는 풀지 않는다
  it('해시가 주소 바이트 상한(2,331)보다 길면 풀지 않고 decompress', () => {
    const hash = compressJson(withLongSentence(payload, noisyText(4000)))
    expect(hash.length).toBeGreaterThan(MAX_URL_BYTES)
    expect(decodePayload(hash)).toEqual({ ok: false, reason: 'decompress' })
  })

  it('풀리지만 JSON이 아니면 json', () => {
    const hash = compressToEncodedURIComponent('this is not json {')
    expect(decodePayload(hash)).toEqual({ ok: false, reason: 'json' })
  })

  const { v: _v, ...noVersion } = payload
  it.each([
    ['언어 값이 틀림', { ...payload, lang: 'ko' }],
    ['배열', [1, 2]],
    ['null', null],
    ['v 키 없음', noVersion],
  ])('스키마를 어기면 schema (%s)', (_label, value) => {
    expect(decodePayload(compressJson(value))).toEqual({ ok: false, reason: 'schema' })
  })

  it('v가 1이 아니면 version', () => {
    expect(decodePayload(compressJson({ ...payload, v: 2 }))).toEqual({
      ok: false,
      reason: 'version',
    })
  })

  it('버전 검사는 스키마 검사보다 먼저다: v 2에 모르는 키가 있어도 version', () => {
    const future = { ...payload, v: 2, patientName: '김환자' }
    expect(decodePayload(compressJson(future))).toEqual({ ok: false, reason: 'version' })
  })
})
