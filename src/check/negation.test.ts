import { describe, expect, it } from 'vitest'
import negationJson from '../data/negation.ko.json'
import { createProhibitionJudge, isProhibition } from './negation'

describe('negation.ko.json', () => {
  // spec §3.3 금지 표현 비교의 표지 9개
  const specMarkers = ['X', '✕', '금지', '말기', '하지 마', '안 됨', '안 됩니다', '마세요', '피하']

  it('spec §3.3의 금지 표지 9개를 모두 포함한다', () => {
    for (const marker of specMarkers) {
      expect(negationJson.markers).toContain(marker)
    }
  })

  it('연결형·격식체 표지와 예외 어간형을 포함한다(G11)', () => {
    expect(negationJson.markers).toEqual(
      expect.arrayContaining(['말고', '하지 말', '지 마십시오', '삼가']),
    )
    expect(negationJson.exceptions).toEqual(
      expect.arrayContaining([
        '잊지 마',
        '잊지 말',
        '걱정하지 마',
        '걱정하지 말',
        '걱정 마',
        '놀라지 마',
        '놀라지 말',
        '빼먹지 마',
        '빼먹지 말',
        '빼먹지 않도록',
      ]),
    )
  })
})

describe('isProhibition', () => {
  it.each([
    '샤워 금지',
    '운전은 하지 마세요',
    '술은 마시지 마세요',
    '짠 음식은 피하세요',
    '임의로 끊지 마세요',
    '샤워하지 말고',
    '술 X',
    '술X',
    '샤워 ✕',
    '운동 안 됨',
    '음주는 안 됩니다',
    '무리한 운동 말기',
    // 공백 변형(«안됨»·«하지마세요»)도 같은 표지로 본다
    '술 안됨',
    '운전하지마세요',
    '음주는 안 됩 니다',
    // 격식체·문어체 표지
    '술은 마시지 마십시오',
    '음주를 삼가세요',
    // «피하» 활용형
    '짠 음식은 피하고',
    '과식 피하기',
    '무리한 운동은 피할 것',
    '술은 피해 주세요',
    // 피하 주사 안내와 금지가 한 구절에 같이 있는 경우
    '인슐린 피하 주사 후 운동은 피하세요',
  ])('«%s»는 금지다', (clause) => {
    expect(isProhibition(clause).kind).toBe('prohibited')
  })

  it.each([
    '샤워하세요',
    '먹어도 되는 약입니다',
    '식사와 상관없습니다',
    '약 먹는 것을 잊지 마세요',
    '걱정하지 마세요',
    '엑스레이 확인',
    'XL 사이즈 붕대',
    'box에 보관',
    'X-ray 확인',
    '',
    // 의학 용어 피하(皮下)
    '인슐린을 피하에 주사하세요',
    '피하지방이 늘 수 있습니다',
    '피하 주사 부위를 바꾸세요',
    '피하로 주사합니다',
    // «X»가 X선·곱셈 기호로 쓰인 경우
    'X선 촬영',
    '1정 X 3회',
    '1정X3회',
    '2 X 3일',
    // «마십시오»는 «마시다»의 격식체이기도 하다
    '물을 충분히 마십시오',
  ])('«%s»는 금지가 아니다', (clause) => {
    expect(isProhibition(clause).kind).toBe('allowed')
  })

  // spec Q-1: 금지가 아닌 부정 표현은 예외 패턴으로 걸러낸다
  it('예외 «잊지 마»: «약 드시는 것 잊지 마세요»는 금지가 아니다', () => {
    expect(isProhibition('약 드시는 것 잊지 마세요').kind).toBe('allowed')
  })

  it('예외 «걱정하지 마»: «붓기는 걱정하지 마세요»는 금지가 아니다', () => {
    expect(isProhibition('붓기는 걱정하지 마세요').kind).toBe('allowed')
  })

  it('예외 «빼먹지 않도록»: «약을 빼먹지 않도록 하세요»는 금지가 아니다', () => {
    expect(isProhibition('약을 빼먹지 않도록 하세요').kind).toBe('allowed')
  })

  it('예외 «놀라지 마»: «소변 색이 변해도 놀라지 마세요»는 금지가 아니다', () => {
    expect(isProhibition('소변 색이 변해도 놀라지 마세요').kind).toBe('allowed')
  })

  it.each([
    '잊지 말고 드세요',
    '약 드시는 것 잊지마세요',
    '걱정하지 말고 쉬세요',
    '걱정 마세요',
    '걱정마세요',
    '놀라지 말고 병원에 연락하세요',
    '약 빼먹지 마세요',
    '약 빼먹지 말고 드세요',
  ])('예외 어간형: «%s»는 금지가 아니다', (clause) => {
    expect(isProhibition(clause).kind).toBe('allowed')
  })

  it('예외 구간을 지운 자리에서 앞뒤 글자가 이어져 표지가 생기지 않는다', () => {
    const judge = createProhibitionJudge({ markers: ['금지'], exceptions: ['잊지마'] })
    expect(judge('금잊지마지').kind).toBe('allowed')
  })

  it('공백이 든 표지를 찾으면 데이터에 적힌 원래 표지를 돌려준다', () => {
    expect(isProhibition('운전하지마')).toEqual({ kind: 'prohibited', marker: '하지 마' })
  })

  it('예외 구간 밖에 금지 표지가 따로 있으면 금지다', () => {
    expect(isProhibition('걱정하지 마세요, 술은 마시지 마세요').kind).toBe('prohibited')
  })

  it('금지 판정에 찾은 표지를 함께 돌려준다', () => {
    expect(isProhibition('샤워 금지')).toEqual({ kind: 'prohibited', marker: '금지' })
  })

  it('주입한 데이터를 바꾸지 않는다', () => {
    const data = { markers: ['금지'], exceptions: ['잊지 마'] }
    const snapshot = structuredClone(data)
    createProhibitionJudge(data)('샤워 금지')
    expect(data).toEqual(snapshot)
  })
})

describe('createProhibitionJudge', () => {
  it('주입한 정상 데이터로 판정한다', () => {
    const judge = createProhibitionJudge({ markers: ['안돼'], exceptions: [] })
    expect(judge('수영 안돼').kind).toBe('prohibited')
    expect(judge('수영 금지').kind).toBe('allowed')
  })

  it.each([
    ['null', null],
    ['배열', []],
    ['markers 없음', { exceptions: [] }],
    ['exceptions 없음', { markers: ['금지'] }],
    ['문자열이 아닌 표지', { markers: [1], exceptions: [] }],
    ['빈 표지', { markers: [''], exceptions: [] }],
    ['빈 markers', { markers: [], exceptions: [] }],
    ['빈 예외', { markers: ['금지'], exceptions: [''] }],
    ['공백뿐인 표지', { markers: [' '], exceptions: [] }],
    ['공백뿐인 예외', { markers: ['금지'], exceptions: ['\t '] }],
  ])('형식이 틀린 데이터(%s)는 예외 없이 판정 불가를 돌려준다', (_label, data) => {
    const judge = createProhibitionJudge(data)
    const result = judge('샤워 금지')
    expect(result.kind).toBe('undeterminable')
    if (result.kind === 'undeterminable') {
      expect(result.reason.length).toBeGreaterThan(0)
    }
  })
})
