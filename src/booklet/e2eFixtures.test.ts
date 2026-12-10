// 환자 화면 e2e 픽스처: 예시 검사 상태에서 만든 QR 주소의 `#` 뒤 문자열을 파일 스냅숏으로 고정한다.
// e2e(Playwright, Node)가 JSON import를 쓰는 앱 모듈을 직접 불러오지 않고 이 파일만 읽게 한다
import { describe, expect, it } from 'vitest'
import { confirmAll, type InputPatch, withInput } from '../../fixtures/booklet/confirmAll.ts'
import { loadClean } from '../../fixtures/examples/checkFixtures.ts'
import { loadPhrases } from '../phrases/load.ts'
import { toPayload } from './payload.ts'
import { decodePayload, encodeQr } from './qr.ts'
import { buildView } from './view.ts'

// 주소 origin은 픽스처에 남지 않는다(`#` 뒤만 쓴다)
const ORIGIN = 'https://example.org'

interface FixtureSource {
  readonly key: string
  readonly example: string
  readonly patch?: InputPatch
}

// 언어별 예시 1건씩 + 다음 진료 시간 있음·날짜만 + 자유 용법 약 포함
const SOURCES: readonly FixtureSource[] = [
  { key: 'en', example: 'ex01' },
  { key: 'zh', example: 'ex02' },
  { key: 'vi', example: 'ex03' },
  { key: 'th', example: 'ex08' },
  {
    key: 'visitTime',
    example: 'ex01',
    patch: { nextVisit: { date: '2026-12-23', time: '09:30', deptCode: 'IM' } },
  },
  { key: 'visitDateOnly', example: 'ex01', patch: { nextVisit: { date: '2026-12-23' } } },
  { key: 'irregularMed', example: 'ex06' },
]

async function fixtureOf({ example, patch }: FixtureSource) {
  const base = loadClean(example)
  const payload = toPayload(confirmAll(patch === undefined ? base : withInput(base, patch)))
  const encoded = await encodeQr(payload, ORIGIN)
  if (!encoded.ok) throw new Error(`encodeQr failed (${example}): ${encoded.reason}`)
  const hash = encoded.url.slice(encoded.url.indexOf('#') + 1)
  const callIf = payload.sections.find((s) => s.section === 'callIf')?.items.length ?? 0
  return {
    example,
    lang: payload.lang,
    hash,
    callIf,
    wardPhone: payload.wardPhone,
    nextVisit: payload.nextVisit ?? null,
    irregularMeds: payload.meds.filter((med) => med.irregular).length,
  }
}

describe('patient e2e payload fixtures', () => {
  it('pins every fixture hash to e2e/patient/fixtures/payloads.json', async () => {
    const entries = await Promise.all(
      SOURCES.map(async (source) => [source.key, await fixtureOf(source)] as const),
    )
    const fixtures = Object.fromEntries(entries)

    // 각 해시가 다시 풀리고 뷰까지 만들어지는지(환자 화면이 오류 화면이 아닌 홈을 보인다)
    const loaded = loadPhrases()
    if (!loaded.ok) throw new Error('phrase data invalid')
    for (const [key, fixture] of entries) {
      const decoded = decodePayload(fixture.hash)
      expect(decoded.ok, key).toBe(true)
      if (decoded.ok) expect(buildView(decoded.payload, loaded.data).ok, key).toBe(true)
    }

    // 픽스처가 원하는 변형을 담는지
    for (const lang of ['en', 'zh', 'vi', 'th'] as const) expect(fixtures[lang]?.lang).toBe(lang)
    expect(fixtures.visitTime?.nextVisit).toMatchObject({ time: '09:30' })
    expect(fixtures.visitDateOnly?.nextVisit).not.toHaveProperty('time')
    expect(fixtures.irregularMed?.irregularMeds).toBeGreaterThan(0)
    for (const [key, fixture] of entries) expect(fixture.callIf, key).toBeGreaterThan(0)

    await expect(`${JSON.stringify(fixtures, null, 2)}\n`).toMatchFileSnapshot(
      '../../e2e/patient/fixtures/payloads.json',
    )
  })
})
