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

describe('isProhibition — 빠져 있던 금지 표지(리뷰 HIGH 1)', () => {
  it.each([
    '상처를 긁지 말 것',
    '술 마시지 말 것',
    '샤워하면 안 돼요',
    '샤워 안 돼',
    '샤워 안돼',
    '상처가 젖지 않도록 하세요',
    '상처가 젖지 않게 하세요',
    '음주는 금물',
    '음주를 금하세요',
    '흡연은 금합니다',
    '샤워 ×',
    '샤워×',
    '샤워 x',
    '술x',
    '술 먹지 마',
    '하시면 안 되고',
    // 낱말 예외(«조금»·«소금»)를 지워도 남은 표지는 금지다
    '조금이라도 마시지 마세요',
    '소금은 금하세요',
  ])('«%s»는 금지다', (clause) => {
    expect(isProhibition(clause).kind).toBe('prohibited')
  })

  it.each([
    // 예외는 새 표지(«지 말»·«지 마»·«않도록»·«않게»)와 겹쳐도 금지가 아니다
    '약을 빼먹지 않도록 하세요',
    '약을 빼먹지 않게 하세요',
    '약 먹는 것을 잊지 않도록 하세요',
    '약 먹는 것을 잊지 않게 하세요',
    '잊지 말고 드세요',
    '걱정하지 마세요',
    '놀라지 말고 병원에 연락하세요',
    // «금하»·«금물»이 낱말 일부인 경우
    '운동은 조금 하세요',
    '지금 하세요',
    '소금 하루 5그램 이하로 드세요',
    '소금물로 입을 헹구세요',
    '운동은 조금 합니다',
    '조금 지나면 괜찮아집니다',
    // 소문자 x·×가 영문 낱말 일부이거나 곱셈 기호인 경우
    'x-ray 확인',
    'box에 보관',
    '1정 x 3회',
    '1정×3회',
    '2 × 3일',
    '하루 3x',
    '하루 3×',
  ])('«%s»는 금지가 아니다', (clause) => {
    expect(isProhibition(clause).kind).toBe('allowed')
  })

  it('×·x 표지를 찾으면 데이터의 표지를 돌려준다', () => {
    expect(isProhibition('샤워 ×')).toEqual({ kind: 'prohibited', marker: '×' })
    expect(isProhibition('샤워 x')).toEqual({ kind: 'prohibited', marker: 'x' })
  })
})

describe('isProhibition — 재리뷰 지적(낱말 경계·좁힌 표지)', () => {
  // 낱말 예외(«지금»·«조금»·«방금»·«소금»)가 어절 경계를 넘어 표지를 지우지 않는다
  it.each([
    '목욕은 2주까지 금지',
    '실밥 제거 전까지 금지',
    '완치될 때까지 금물',
    '욕조 금지',
    '찜질방 금지',
    '사우나, 찜질방 금지',
    '지금부터 샤워 금지',
    '소금 섭취 금지',
    // 낱말 표지 «금주»·«금연»·«금식»
    '금주, 금연',
    '자정부터 금식',
    '오늘부터 금연하세요',
    '수술 전 금식입니다',
    // «않도록 하»·«않게 하»
    '샤워하지 않도록 하세요',
    '상처가 젖지 않게 해 주세요',
    // «않도록·않게» 뒤 서술어가 «하·해·주의·조심·유의»
    '샤워하지 않도록 주의',
    '물에 닿지 않게 주의하세요',
    '넘어지지 않도록 조심하세요',
    '긁지 않게 유의하세요',
    '드시지 마십쇼',
    // «지 마» 뒤에 어미가 오는 경우
    '드시지 마시고 쉬세요',
    '술 먹지 마.',
    '먹지 마라',
  ])('«%s»는 금지다', (clause) => {
    expect(isProhibition(clause).kind).toBe('prohibited')
  })

  it.each([
    // 목적절의 «않도록»·«않게»는 금지 지시가 아니다
    '탈수되지 않도록 물을 많이 드세요',
    '덧나지 않게 상처를 소독하세요',
    '하루도 빠지지 않게 매일 드세요',
    '늦지 않게 오세요',
    // «지마다»는 «지 마»가 아니다
    '가지마다 약을 바르세요',
    // 낱말 표지는 어절 중간에서 맞지 않는다(«지금 주사»·«지금 연락»)
    '지금 주사를 맞으세요',
    '지금 연락하세요',
    '방금 식사를 했으면 30분 뒤에 드세요',
  ])('«%s»는 금지가 아니다', (clause) => {
    expect(isProhibition(clause).kind).toBe('allowed')
  })
})

describe('createProhibitionJudge', () => {
  it('주입한 정상 데이터로 판정한다', () => {
    const judge = createProhibitionJudge({ markers: ['안돼'], exceptions: [] })
    expect(judge('수영 안돼').kind).toBe('prohibited')
    expect(judge('수영 금지').kind).toBe('allowed')
  })

  it('낱말 표지·낱말 예외는 어절 앞에서만 맞춘다', () => {
    const judge = createProhibitionJudge({
      markers: ['금지'],
      exceptions: [],
      wordMarkers: ['금주'],
      wordExceptions: ['조금'],
    })
    expect(judge('금주')).toEqual({ kind: 'prohibited', marker: '금주' })
    expect(judge('지금 주사').kind).toBe('allowed')
    expect(judge('조금 걸으세요').kind).toBe('allowed')
    expect(judge('욕조 금지').kind).toBe('prohibited')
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
    ['공백이 든 낱말 표지', { markers: ['금지'], exceptions: [], wordMarkers: ['금 주'] }],
    ['문자열이 아닌 낱말 예외', { markers: ['금지'], exceptions: [], wordExceptions: [1] }],
  ])('형식이 틀린 데이터(%s)는 예외 없이 판정 불가를 돌려준다', (_label, data) => {
    const judge = createProhibitionJudge(data)
    const result = judge('샤워 금지')
    expect(result.kind).toBe('undeterminable')
    if (result.kind === 'undeterminable') {
      expect(result.reason.length).toBeGreaterThan(0)
    }
  })
})

describe('isProhibition — PR 리뷰 HIGH 1(«안 되»·«불가»·«금기»·«지 않기»·«않아야»)', () => {
  it.each([
    ['음주는 안 된다', '안 된다'],
    ['샤워는 안 되며', '안 되'],
    ['술은 안 되고', '안 되'],
    ['샤워 안 되요', '안 되'],
    ['샤워하면 안 됩니다', '안 됩니다'],
    ['하시면 안 되고', '안 되'],
    ['샤워 불가', '불가'],
    ['샤워불가', '불가'],
    ['음주 불가능', '불가'],
    ['자몽주스 금기', '금기'],
    ['금기 약물', '금기'],
    ['상처 긁지 않기', '지 않기'],
    ['상처가 물에 닿지 않아야 합니다', '않아야'],
  ])('«%s»는 금지다(표지 «%s»)', (clause, marker) => {
    expect(isProhibition(clause)).toEqual({ kind: 'prohibited', marker })
  })

  it.each([
    // «불가피»는 «불가»가 아니다
    '불가피하게 드셔야 하면 연락하세요',
    '불가피한 경우 의사와 상의하세요',
    // «금기»는 어절 앞에서만 맞춘다(«입금 기한»·«지금 기다리세요»)
    '입금 기한을 확인하세요',
    '지금 기다리세요',
    // 예외: 잊지·빼먹지 + «않기»·«않아야»
    '약 먹는 것 잊지 않기',
    '약을 빼먹지 않아야 합니다',
    '약 먹는 것을 잊지 않아야 해요',
    '빼먹지 않기',
  ])('«%s»는 금지가 아니다', (clause) => {
    expect(isProhibition(clause).kind).toBe('allowed')
  })
})

describe('isProhibition — PR 2차 리뷰 MEDIUM 3·LOW 4(«안 되»·«불가» 범위)', () => {
  it.each([
    // 금지 활용형만 표지다
    '음주는 안 된다',
    '샤워는 안 되며',
    '술은 안 되고',
    '샤워 안 되요',
    '샤워 안 돼요',
    '샤워는 안 됩니다',
    '하시면 안 되고',
    '샤워하면 안 되는 기간입니다',
    '샤워는 안 되니 주의',
    '음주는 안 되므로',
    '샤워 안되며',
    '샤워 안 되.',
    // «불가»는 원문에서 붙어 있을 때만
    '샤워불가',
    '샤워 불가',
    '음주 불가능',
  ])('«%s»는 금지다', (clause) => {
    expect(isProhibition(clause).kind).toBe('prohibited')
  })

  it.each([
    // 증상 조건절의 «안 되»는 금지가 아니다
    '지혈이 안 되면 병원에 연락하세요',
    '열이 조절이 안 되는 경우 연락하세요',
    '배뇨가 안 되거나 열이 나면 내원하세요',
    '식사가 안 되어 힘들면 연락하세요',
    '소화가 안 되실 때 드세요',
    // 이중 부정은 금지가 아니다
    '샤워가 안 되는 것은 아닙니다',
    '샤워하면 안 되는 건 아니에요',
    '운동이 안 되는 게 아닙니다',
    // «불가»가 어절 경계를 넘으면 표지가 아니다
    '이불 가볍게 덮으세요',
  ])('«%s»는 금지가 아니다', (clause) => {
    expect(isProhibition(clause).kind).toBe('allowed')
  })

  it('«안 되»·«불가» 표지를 찾으면 데이터의 표지를 돌려준다', () => {
    expect(isProhibition('샤워는 안 되며')).toEqual({ kind: 'prohibited', marker: '안 되' })
    expect(isProhibition('샤워 불가')).toEqual({ kind: 'prohibited', marker: '불가' })
  })
})

describe('isProhibition — PR 3차 리뷰 MEDIUM 2·LOW 4(«안 되» 활용형·인용형 이중 부정)', () => {
  it.each([
    '목욕은 안 되지만, 샤워는 됩니다',
    '목욕은 안 되지만',
    '샤워는 안 되세요',
    '목욕은 안 되십니다',
    '샤워는 안 되십시오',
    '술은 안 되지',
    '술은 안 되잖아요',
    '술은 안 되네요',
  ])('«%s»는 금지다', (clause) => {
    expect(isProhibition(clause)).toEqual({ kind: 'prohibited', marker: '안 되' })
  })

  it.each([
    // 증상 조건절은 계속 금지가 아니다
    '지혈이 안 되면 병원에 연락하세요',
    '배뇨가 안 되거나 열이 나면 내원하세요',
    '조절이 안 되는 경우 연락하세요',
    '식사가 안 되어 힘들면 연락하세요',
    '소화가 안 되실 때 드세요',
    // 인용형 이중 부정
    '샤워가 안 된다는 것은 아닙니다',
    '샤워가 안 된다는 건 아니에요',
    '운동이 안 된다는 게 아닙니다',
    // «아닙니다»의 «닙»도 예외로 지운다(«면 안 되» 앞에 붙은 이중 부정 포함)
    '샤워하면 안 되는 것은 아닙니다',
    '샤워하면 안 되는 게 아닙니다',
  ])('«%s»는 금지가 아니다', (clause) => {
    expect(isProhibition(clause).kind).toBe('allowed')
  })
})

describe('isProhibition — PR 4차 리뷰(«안 되지 않~»·이중 부정 «것이»·«아님»)', () => {
  it.each([
    '배뇨가 안 되지 않는지 확인하세요',
    '지혈이 안 되지 않는지 관찰하세요',
    '소화가 안 되지 않았는지 확인하세요',
    '열이 조절이 안 되지 않나요?',
    // 이중 부정 «안 되지 않습/않아/않는다»
    '샤워가 안 되지 않습니다',
    '샤워가 안 되지 않아요',
    '샤워가 안 되지 않는다',
    // «것이»·«아님»
    '샤워하면 안 되는 것이 아닙니다',
    '샤워가 안 된다는 것이 아닙니다',
    '샤워하면 안 되는 것은 아님',
    '샤워가 안 된다는 것은 아님',
    '샤워가 안 된다는 게 아님',
    // 기존 12개 조합
    '샤워가 안 되는 것은 아닙니다',
    '샤워가 안 되는 것은 아니에요',
    '샤워하면 안 되는 건 아니에요',
    '샤워하면 안 되는 건 아닙니다',
    '운동이 안 되는 게 아닙니다',
    '운동이 안 되는 게 아니에요',
    '샤워가 안 된다는 것은 아닙니다',
    '샤워가 안 된다는 것은 아니에요',
    '샤워가 안 된다는 건 아니에요',
    '샤워가 안 된다는 건 아닙니다',
    '운동이 안 된다는 게 아닙니다',
    '운동이 안 된다는 게 아니에요',
  ])('«%s»는 금지가 아니다', (clause) => {
    expect(isProhibition(clause).kind).toBe('allowed')
  })

  it.each([
    '술은 안 되지',
    '술은 안 되지.',
    '술은 안 되지, 담배도',
    // 이중 부정 구간을 지워도 뒤의 금지 표지는 남는다
    '샤워가 안 되는 것은 아니지만, 목욕은 안 됩니다',
    '샤워가 안 되는 것이 아니고 목욕 금지',
  ])('«%s»는 금지다', (clause) => {
    expect(isProhibition(clause).kind).toBe('prohibited')
  })
})

describe('isProhibition — PR 5차 리뷰 선택 보강(«면 안 되» 이중 부정·붙여 쓰기)', () => {
  it.each([
    '샤워하면 안 되지 않습니다',
    '샤워하면 안 되지 않아요',
    '샤워하면 안 되지 않는다',
    '샤워하면 안되는것이아닙니다',
    '샤워하면 안되지않습니다',
  ])('«%s»는 금지가 아니다', (clause) => {
    expect(isProhibition(clause).kind).toBe('allowed')
  })
})
