import { describe, expect, it } from 'vitest'
import {
  comparePairProhibition,
  pairClauses,
  splitClauses,
  splitClauseUnits,
  tokens,
} from './clauses'
import { isProhibition } from './negation'

// 테스트용 금지 여부 판정. 실제 판정(negation.ts)은 따로 만들어지므로 여기서는 단순 문자열 포함으로 흉내 낸다
const isProhibited = (clause: string): boolean => /금지|마세요|말기|말고/.test(clause)

describe('splitClauses', () => {
  it.each([
    ['쉼표', '샤워 금지, 운동 금지', ['샤워 금지', '운동 금지']],
    ['빗금', '샤워 금지/운동 금지', ['샤워 금지', '운동 금지']],
    ['쌍반점', '샤워 금지; 운동 금지', ['샤워 금지', '운동 금지']],
    ['그리고', '샤워 금지 그리고 운동 금지', ['샤워 금지', '운동 금지']],
    ['구분자와 연결 어미', '샤워하지 말고, 걷기는 하세요', ['샤워하지 말고', '걷기는 하세요']],
    ['연결 어미 고', '열이 나고 떨리면', ['열이 나고', '떨리면']],
  ])('%s로 구절을 나눈다', (_label, sentence, expected) => {
    expect(splitClauses(sentence)).toEqual(expected)
  })

  it('빈 구절과 공백만 있는 구절은 버린다', () => {
    expect(splitClauses(', 샤워 금지,, ;  / 그리고')).toEqual(['샤워 금지'])
  })

  it('빈 문장은 빈 목록이다', () => {
    expect(splitClauses('')).toEqual([])
    expect(splitClauses('   ')).toEqual([])
  })

  it('문장 끝 어절의 고(뒤에 공백 없음)는 나누지 않는다', () => {
    expect(splitClauses('약을 드시고')).toEqual(['약을 드시고'])
  })

  it('숫자 사이의 쉼표·빗금은 구분자로 보지 않는다', () => {
    expect(splitClauses('1,000mg 드세요')).toEqual(['1,000mg 드세요'])
    expect(splitClauses('1/2정 드세요, 하루 2회')).toEqual(['1/2정 드세요', '하루 2회'])
  })

  it('쌍반점은 숫자 사이에서도 구분자다', () => {
    expect(splitClauses('하루 1;2회 복용')).toEqual(['하루 1', '2회 복용'])
  })

  // spec §3.3 개정(G19): 문장 끝(«.»·«?»·«!» 뒤 공백이나 글 끝, «。»는 항상)에서도 나누고 문장 끝 부호는 버린다
  it.each([
    [
      '마침표',
      '샤워해도 됩니다. 욕조 목욕은 하지 마세요.',
      ['샤워해도 됩니다', '욕조 목욕은 하지 마세요'],
    ],
    ['물음표', '괜찮나요? 아니요', ['괜찮나요', '아니요']],
    ['느낌표', '꼭 드세요! 끊지 마세요', ['꼭 드세요', '끊지 마세요']],
    ['줄바꿈 앞 마침표', '샤워 금지.\n운동 금지', ['샤워 금지', '운동 금지']],
    ['중국어 마침표(뒤 공백 없음)', '可以淋浴。不要泡澡。', ['可以淋浴', '不要泡澡']],
    ['중국어 마침표(뒤 공백 있음)', '可以淋浴。 不要泡澡', ['可以淋浴', '不要泡澡']],
  ])('문장 끝(%s)에서 구절을 나눈다', (_label, sentence, expected) => {
    expect(splitClauses(sentence)).toEqual(expected)
  })

  it('글 끝의 문장 부호는 빈 구절을 만들지 않고 버린다', () => {
    expect(splitClauses('샤워하지 마세요.')).toEqual(['샤워하지 마세요'])
    expect(splitClauses('샤워하지 마세요?!')).toEqual(['샤워하지 마세요'])
    expect(splitClauses('.')).toEqual([])
  })

  it('소수점(38.5도)과 뒤에 공백이 없는 마침표는 나누지 않는다', () => {
    expect(splitClauses('열이 38.5도 이상')).toEqual(['열이 38.5도 이상'])
    expect(splitClauses('Dr.Kim 외래')).toEqual(['Dr.Kim 외래'])
    expect(splitClauses('열이 38.5도 이상이면 연락하세요.')).toEqual([
      '열이 38.5도 이상이면 연락하세요',
    ])
  })

  it('문장 끝 부호를 버려도 토큰·금지 판정 입력은 부호가 있을 때와 같다', () => {
    const [clause] = splitClauses('욕조 목욕은 하지 마세요.')
    expect(tokens(clause ?? '')).toEqual(tokens('욕조 목욕은 하지 마세요.'))
    // 엔진이 쓰는 실제 금지 판정(negation.ts)도 부호 유무와 관계없이 같다
    expect(isProhibition(clause ?? '')).toEqual(isProhibition('욕조 목욕은 하지 마세요.'))
    expect(isProhibition(clause ?? '').kind).toBe('prohibited')
  })

  it('구절 안의 연속 공백을 하나로 줄인다', () => {
    expect(splitClauses('  샤워   금지  ')).toEqual(['샤워 금지'])
  })
})

describe('splitClauses — 술어를 함께 쓰는 나열(리뷰 HIGH 2)', () => {
  it.each([
    ['명사 둘', '음주, 흡연 금지', ['음주, 흡연 금지']],
    ['명사 둘 + 기간', '샤워, 목욕 3일간 금지', ['샤워, 목욕 3일간 금지']],
    ['명사 셋', '음주, 흡연, 사우나 금지', ['음주, 흡연, 사우나 금지']],
    ['조사 붙은 명사', '음주, 흡연은 하지 마세요', ['음주, 흡연은 하지 마세요']],
    ['꾸밈말 + 명사 + 조사', '짠 음식과, 술 금지', ['짠 음식과, 술 금지']],
    ['여러 어절 + 조사 «는»', '뜨거운 사우나는, 수영 금지', ['뜨거운 사우나는, 수영 금지']],
    ['빗금 나열', '음주/흡연 금지', ['음주, 흡연 금지']],
    ['그리고 나열', '음주 그리고 흡연 금지', ['음주, 흡연 금지']],
    ['기호 표지', '샤워, 목욕 X', ['샤워, 목욕 X']],
    ['«기»로 끝나는 명사형', '달리기, 등산 금지', ['달리기, 등산 금지']],
    ['«넘기»', '줄넘기, 수영 금지', ['줄넘기, 수영 금지']],
  ])('맨 명사구(%s)는 뒤 구절에 붙인다', (_label, sentence, expected) => {
    expect(splitClauses(sentence)).toEqual(expected)
  })

  it.each([
    ['서술어 있음', '샤워하지 말고, 걷기는 하세요', ['샤워하지 말고', '걷기는 하세요']],
    ['숫자 있음', '1회 2정, 하루 3회', ['1회 2정', '하루 3회']],
    ['금지 명사', '샤워 금지, 운동 허용', ['샤워 금지', '운동 허용']],
    ['허용 명사', '샤워 가능, 목욕 금지', ['샤워 가능', '목욕 금지']],
    ['기호 X', '샤워 X, 걷기 허용', ['샤워 X', '걷기 허용']],
    ['명사형 어미', '샤워 괜찮음, 목욕 금지', ['샤워 괜찮음', '목욕 금지']],
    [
      '어절 넷 이상',
      '아침에는 식사와 함께 바로, 저녁에는 드세요',
      ['아침에는 식사와 함께 바로', '저녁에는 드세요'],
    ],
    ['문장 끝을 넘지 않음', '음주. 흡연 금지', ['음주', '흡연 금지']],
    // 여러 어절은 마지막 어절이 조사로 끝날 때만 붙인다(허용 서술어를 삼키지 않도록)
    ['«오케이»', '샤워 오케이, 목욕 금지', ['샤워 오케이', '목욕 금지']],
    ['«자유»', '산책 자유, 수영 금지', ['산책 자유', '수영 금지']],
    ['«무방»', '샤워 무방, 목욕 금지', ['샤워 무방', '목욕 금지']],
    ['«적당히»', '음주 적당히, 흡연 금지', ['음주 적당히', '흡연 금지']],
    ['조사 없는 여러 어절', '짠 음식, 술 금지', ['짠 음식', '술 금지']],
    [
      '조사 없는 어절 넷',
      '뜨거운 물 목욕 사우나, 수영 금지',
      ['뜨거운 물 목욕 사우나', '수영 금지'],
    ],
    ['마지막 구절은 붙일 곳이 없음', '흡연 금지, 음주', ['흡연 금지', '음주']],
    ['연결 어미 «하고»', '따뜻한 물로 샤워하고, 목욕 금지', ['따뜻한 물로 샤워하고', '목욕 금지']],
    ['부사 «많이»', '물 많이, 짠 음식 금지', ['물 많이', '짠 음식 금지']],
    ['«가»로 끝나는 어절', '물 한 모금 정도가, 술 금지', ['물 한 모금 정도가', '술 금지']],
  ])('맨 명사구가 아니면(%s) 전처럼 나눈다', (_label, sentence, expected) => {
    expect(splitClauses(sentence)).toEqual(expected)
  })
})

describe('splitClauses — 금지 판정 함수 주입', () => {
  it('주입한 판정 함수로 뒤 구절의 금지 여부를 본다', () => {
    expect(splitClauses('음주, 흡연 금지', () => false)).toEqual(['음주', '흡연 금지'])
    expect(splitClauses('음주, 흡연 허용', (clause) => clause.includes('허용'))).toEqual([
      '음주, 흡연 허용',
    ])
  })
})

describe('splitClauseUnits — 금지 여부 불명 표시', () => {
  it.each([
    ['조사 없는 여러 어절 + 뒤 금지', '짠 음식, 술 금지', [true, false]],
    ['어절 넷 + 뒤 금지', '뜨거운 물 목욕 사우나, 수영 금지', [true, false]],
    ['«오케이»도 명사 어절로 본다', '샤워 오케이, 목욕 금지', [true, false]],
    ['뒤 구절이 허용', '짠 음식, 술 허용', [false, false]],
    ['합쳐진 나열', '음주, 흡연 금지', [false]],
    ['서술성 낱말', '샤워 가능, 목욕 금지', [false, false]],
    ['한 어절은 합쳐진다', '샤워, 목욕 금지', [false]],
    ['숫자', '1회 2정, 수영 금지', [false, false]],
    ['마지막 구절', '수영 금지, 짠 음식', [false, false]],
  ])('%s', (_label, sentence, expected) => {
    expect(splitClauseUnits(sentence).map((unit) => unit.uncertain)).toEqual(expected)
  })

  it('텍스트는 splitClauses와 같다', () => {
    const sentence = '짠 음식, 술 금지. 음주, 흡연 금지'
    expect(splitClauseUnits(sentence).map((unit) => unit.text)).toEqual(splitClauses(sentence))
  })

  it('주입한 판정 함수로 뒤 구절의 금지 여부를 본다', () => {
    expect(splitClauseUnits('짠 음식, 술 금지', () => false).map((u) => u.uncertain)).toEqual([
      false,
      false,
    ])
  })
})

describe('splitClauseUnits — 서술어 없는 구절과 불명 전파(PR 리뷰 HIGH 2·3)', () => {
  it.each([
    ['나열 중간 불명 → 앞 맨 명사도 불명', '음주, 뜨거운 사우나, 흡연 금지', [true, true, false]],
    ['«달리기» 앞 전파', '달리기, 격렬한 운동, 수영 금지', [true, true, false]],
    ['«지»로 끝나는 명사는 합치지 않고 불명', '마사지, 찜질 금지', [true, false]],
    ['«라»로 끝나는 명사', '콜라, 커피 금지', [true, false]],
    ['«면»으로 끝나는 명사', '라면, 과자 금지', [true, false]],
    ['숫자+기간 수식어', '3일간 샤워, 7일간 목욕 금지', [true, false]],
    ['«1주일» 수식어', '1주일 음주, 2주일 흡연 금지', [true, false]],
    ['종결 어미 «하세요»', '샤워하세요, 목욕 금지', [false, false]],
    ['연결 어미 «드시고»', '물을 많이 드시고, 술은 금지', [false, false]],
    ['연결 어미 «하며»', '가볍게 산책하며, 수영 금지', [false, false]],
    ['«됩니다»', '샤워는 됩니다, 목욕 금지', [false, false]],
    ['«해도»', '샤워는 해도, 목욕 금지', [false, false]],
    ['«산책하기,»처럼 합쳐지는 한 어절은 그대로 합친다', '산책하기, 수영 금지', [false]],
    ['서술성 낱말 «괜찮»', '샤워 괜찮아, 목욕 금지', [false, false]],
    ['숫자·단위만 있는 구절', '1회 2정, 수영 금지', [false, false]],
    ['뒤가 허용이면 전파하지 않는다', '마사지, 찜질 가능', [false, false]],
  ])('%s', (_label, sentence, expected) => {
    expect(splitClauseUnits(sentence).map((unit) => unit.uncertain)).toEqual(expected)
  })

  it('문장 끝을 넘어서는 불명으로 보지 않는다', () => {
    expect(splitClauseUnits('마사지. 찜질 금지').map((unit) => unit.uncertain)).toEqual([
      false,
      false,
    ])
  })
})

describe('splitClauseUnits — PR 2차 리뷰 HIGH 1·2(명사형 «하기»·행위 명사·연결 어미)', () => {
  it.each([
    ['여러 어절 명사형 «하기»', '무리한 운동하기, 수영 금지', [true, false]],
    ['«샤워하기»', '뜨거운 물로 샤워하기, 목욕 금지', [true, false]],
    ['행위 명사 «섭취»', '카페인 섭취, 음주 금지', [true, false]],
    ['행위 명사 «복용»', '아스피린 복용, 음주 금지', [true, false]],
    ['행위 명사 «사용»', '파스 사용, 목욕 금지', [true, false]],
    ['허용 서술성 낱말 «가능»은 서술어', '샤워 가능, 목욕 금지', [false, false]],
    ['대조 «지만»', '샤워는 해도 되지만, 목욕은 금지', [false, false]],
    ['대조 «으나»', '가벼운 산책은 좋으나, 무리한 운동 금지', [false, false]],
    ['«는데»', '샤워는 하는데, 목욕은 금지', [false, false]],
    ['«있음»', '샤워할 수 있음, 목욕 금지', [false, false]],
    ['«없음»', '샤워는 상관없음, 목욕 금지', [false, false]],
    ['«좋음»', '산책은 좋음, 수영 금지', [false, false]],
    ['«돼»', '샤워는 돼, 목욕 금지', [false, false]],
    ['조건 «우면»', '어지러우면, 운전하지 마세요', [false, false]],
    ['조건 «이면»', '열이 38도 이상이면, 샤워 금지', [false, false]],
    ['조건 «으면»', '상처가 아물었으면, 목욕 금지', [false, false]],
    ['조건 «하면»', '운동하면, 수영 금지', [false, false]],
    ['조건 «되면»', '열이 심해지게 되면, 외출 금지', [false, false]],
    ['조건 «나면»', '열이 나면, 샤워 금지', [false, false]],
    // 명사 끝 «라면»은 조건 어미가 아니다
    ['명사 «라면»은 여전히 불명', '라면, 과자 금지', [true, false]],
  ])('%s', (_label, sentence, expected) => {
    expect(splitClauseUnits(sentence).map((unit) => unit.uncertain)).toEqual(expected)
  })
})

describe('splitClauseUnits — PR 3차 리뷰 HIGH 1·LOW 3(«거나»·조건 «~면»)', () => {
  it.each([
    ['선택 나열 «긁거나»', '상처를 긁거나, 문지르지 마세요', [true, false]],
    ['«들거나»', '무거운 것을 들거나, 격렬한 운동 금지', [true, false]],
    ['«마시거나»', '술을 마시거나, 흡연 금지', [true, false]],
    ['«샤워하거나»', '뜨거운 물로 샤워하거나, 목욕 금지', [true, false]],
    ['«가거나»', '사우나에 가거나, 탕 목욕 금지', [true, false]],
    ['조건 «생기면»', '출혈이 생기면, 샤워 금지', [false, false]],
    ['조건 «심해지면»', '통증이 심해지면, 운동 금지', [false, false]],
    ['조건 «쓰리면»', '속이 쓰리면, 복용 금지', [false, false]],
    ['조건 «나오면»', '피가 나오면, 샤워 금지', [false, false]],
    ['명사 «냉면»', '냉면, 라면 금지', [true, false]],
    ['명사 «수면»은 조건 어미가 아니다', '짧은 수면, 음주 금지', [true, false]],
  ])('%s', (_label, sentence, expected) => {
    expect(splitClauseUnits(sentence).map((unit) => unit.uncertain)).toEqual(expected)
  })
})

describe('comparePairProhibition', () => {
  const pair = { left: '짠 음식', right: '음식 금지' }
  const none = new Set<string>()
  it.each([
    ['양쪽 불명', { left: new Set(['짠 음식']), right: new Set(['음식 금지']) }, 'uncertain'],
    ['왼쪽 불명 + 오른쪽 금지', { left: new Set(['짠 음식']), right: none }, 'uncertain'],
    ['오른쪽 불명 + 왼쪽 허용', { left: none, right: new Set(['음식 금지']) }, 'uncertain'],
    ['불명 없음 + 금지 여부 다름', { left: none, right: none }, 'reversed'],
  ] as const)('%s', (_label, uncertain, expected) => {
    expect(comparePairProhibition(pair, isProhibited, uncertain)).toBe(expected)
  })

  it('불명이 없고 금지 여부가 같으면 같음이다', () => {
    const same = { left: '음식 금지', right: '음식은 마세요' }
    expect(comparePairProhibition(same, isProhibited, { left: none, right: none })).toBe('same')
  })

  it('한쪽이라도 불명이면 상대의 금지 여부와 관계없이 불명이다', () => {
    const allowed = { left: '짠 음식', right: '음식 허용' }
    expect(
      comparePairProhibition(allowed, isProhibited, { left: new Set(['짠 음식']), right: none }),
    ).toBe('uncertain')
    const flipped = { left: '음식 금지', right: '짠 음식' }
    expect(
      comparePairProhibition(flipped, isProhibited, { left: none, right: new Set(['짠 음식']) }),
    ).toBe('uncertain')
  })
})

describe('tokens', () => {
  it.each([
    ['샤워하지', ['샤워']],
    ['샤워하세요', ['샤워']],
    ['샤워하고', ['샤워']],
    ['걷기는', ['걷기']],
    ['병원에서', ['병원']],
    ['상처를', ['상처']],
    ['운동도', ['운동']],
    // 조사·어미가 겹쳐도 반복해서 자른다
    ['샤워하지마세요', ['샤워']],
    ['샤워하지말고', ['샤워']],
    ['마시지', ['마시']],
    ['마시세요', ['마시']],
    ['마시지 마세요', ['마시']],
    ['샤워해도', ['샤워']],
    ['샤워해야', ['샤워']],
    ['운동하면서', ['운동']],
    ['운동하는', ['운동']],
  ])('%s에서 어절 끝 조사·어미를 잘라 %j를 남긴다', (clause, expected) => {
    expect(tokens(clause)).toEqual(expected)
  })

  it('허용·금지 서술어(됩니다·안됩니다·됨)는 토큰에서 뺀다', () => {
    expect(tokens('샤워해도 됩니다')).toEqual(['샤워'])
    expect(tokens('샤워 안됩니다')).toEqual(['샤워'])
    expect(tokens('샤워 됨')).toEqual(['샤워'])
  })

  it('두 글자 미만 한글 토큰은 버린다', () => {
    expect(tokens('약을 물로')).toEqual([])
  })

  it('조사·어미만 남는 어절(하세요·마세요 등)은 버린다', () => {
    expect(tokens('샤워하지 마세요')).toEqual(['샤워'])
    expect(tokens('걷기는 하세요')).toEqual(['걷기'])
  })

  it('영문 토큰은 소문자로 그대로 남긴다(PO·bid)', () => {
    expect(tokens('PO bid')).toEqual(['po', 'bid'])
    expect(tokens('PO로 복용')).toEqual(['po', '복용'])
  })

  it('한 글자 영문(X 기호)은 토큰으로 보지 않는다', () => {
    expect(tokens('샤워 X')).toEqual(['샤워'])
  })

  it('숫자 바로 뒤의 단위(한글·영문)는 토큰으로 보지 않는다', () => {
    expect(tokens('7일간 1회 500mg')).toEqual([])
  })

  it('구절 사이에 흔히 공유되는 낱말(동안·하루·금지 등)은 토큰에서 뺀다', () => {
    expect(tokens('7일 동안 샤워 금지')).toEqual(['샤워'])
    expect(tokens('하루 3회 매일')).toEqual([])
  })

  it('같은 토큰은 한 번만 남기고 등장 순서를 지킨다', () => {
    expect(tokens('운동과 샤워, 샤워는 운동')).toEqual(['운동', '샤워'])
  })

  it('빈 구절은 빈 목록이다', () => {
    expect(tokens('')).toEqual([])
  })
})

describe('pairClauses', () => {
  it('공유 토큰이 가장 많은 구절끼리 짝짓는다', () => {
    const result = pairClauses(
      ['3일 샤워 금지', '7일 운동 금지'],
      ['7일 동안 샤워하지 마세요'],
      isProhibited,
    )
    expect(result.pairs).toEqual([{ left: '3일 샤워 금지', right: '7일 동안 샤워하지 마세요' }])
    expect(result.ambiguous).toEqual([])
    expect(result.unpairedLeft).toEqual(['7일 운동 금지'])
    expect(result.unpairedRight).toEqual([])
  })

  it('공유 토큰이 없으면 같은 순서의 구절끼리 짝짓는다', () => {
    const result = pairClauses(['1회 2정', '하루 3회'], ['1회 3정', '하루 2회'], isProhibited)
    expect(result.pairs).toEqual([
      { left: '1회 2정', right: '1회 3정' },
      { left: '하루 3회', right: '하루 2회' },
    ])
    expect(result.ambiguous).toEqual([])
    expect(result.unpairedLeft).toEqual([])
    expect(result.unpairedRight).toEqual([])
  })

  it('순서가 바뀐 구절도 공유 토큰으로 짝짓는다', () => {
    const result = pairClauses(
      ['샤워하지 말고', '걷기는 하세요'],
      ['걷기는 하지 마세요', '샤워하세요'],
      isProhibited,
    )
    expect(result.pairs).toEqual([
      { left: '샤워하지 말고', right: '샤워하세요' },
      { left: '걷기는 하세요', right: '걷기는 하지 마세요' },
    ])
  })

  it('점수가 높은 짝을 먼저 고른다', () => {
    const result = pairClauses(
      ['상처 소독', '상처 소독 매번 거즈'],
      ['상처 거즈 소독'],
      isProhibited,
    )
    expect(result.pairs).toEqual([{ left: '상처 소독 매번 거즈', right: '상처 거즈 소독' }])
    expect(result.unpairedLeft).toEqual(['상처 소독'])
  })

  it('왼쪽 구절의 동점 후보들이 금지 여부가 다르면 ambiguous로 둔다', () => {
    const result = pairClauses(['샤워하지 마세요'], ['샤워 금지', '샤워 허용'], isProhibited)
    expect(result.ambiguous).toEqual(['샤워하지 마세요'])
    // 오른쪽 후보끼리 갈리면 오른쪽 구절은 소비하지 않으므로 대응 오른쪽 구절이 빈 묶음이다
    expect(result.ambiguousGroups).toEqual([{ left: ['샤워하지 마세요'], right: [] }])
    expect(result.pairs).toEqual([])
    expect(result.unpairedLeft).toEqual([])
    expect(result.unpairedRight).toEqual(['샤워 금지', '샤워 허용'])
  })

  it('왼쪽 구절의 동점 후보들이 금지 여부가 같으면 앞선 오른쪽 구절과 짝짓는다', () => {
    const result = pairClauses(['샤워하지 마세요'], ['샤워 금지', '샤워 말기'], isProhibited)
    expect(result.ambiguous).toEqual([])
    expect(result.pairs).toEqual([{ left: '샤워하지 마세요', right: '샤워 금지' }])
    expect(result.unpairedRight).toEqual(['샤워 말기'])
  })

  it('오른쪽 구절의 동점 후보들이 금지 여부가 다르면 왼쪽 구절을 ambiguous로 둔다', () => {
    const result = pairClauses(['샤워 금지', '샤워 허용'], ['샤워하세요'], isProhibited)
    expect(result.ambiguous).toEqual(['샤워 금지'])
    // 왼쪽 후보끼리 갈리면 그 오른쪽 구절을 짝 없이 소비해 한 묶음으로 둔다
    expect(result.ambiguousGroups).toEqual([{ left: ['샤워 금지'], right: ['샤워하세요'] }])
    expect(result.pairs).toEqual([])
    expect(result.unpairedLeft).toEqual(['샤워 허용'])
    expect(result.unpairedRight).toEqual([])
  })

  it('오른쪽 구절의 동점 후보들이 금지 여부가 같으면 앞선 왼쪽 구절과 짝짓는다', () => {
    const result = pairClauses(['샤워 금지', '샤워 말기'], ['샤워하지 마세요'], isProhibited)
    expect(result.ambiguous).toEqual([])
    expect(result.pairs).toEqual([{ left: '샤워 금지', right: '샤워하지 마세요' }])
    expect(result.unpairedLeft).toEqual(['샤워 말기'])
  })

  it('구절 수가 다르면 남은 구절이 unpairedLeft·unpairedRight로 나온다', () => {
    const moreLeft = pairClauses(['걷기 허용', '샤워 금지'], ['걷기 허용'], isProhibited)
    expect(moreLeft.pairs).toEqual([{ left: '걷기 허용', right: '걷기 허용' }])
    expect(moreLeft.unpairedLeft).toEqual(['샤워 금지'])
    expect(moreLeft.unpairedRight).toEqual([])

    const moreRight = pairClauses(['1회 2정'], ['1회 2정', '하루 3회'], isProhibited)
    expect(moreRight.pairs).toEqual([{ left: '1회 2정', right: '1회 2정' }])
    expect(moreRight.unpairedLeft).toEqual([])
    expect(moreRight.unpairedRight).toEqual(['하루 3회'])
  })

  it('점수 짝을 고른 뒤 남은 구절끼리 같은 순서로 짝짓는다', () => {
    const result = pairClauses(
      ['1회 2정', '샤워 금지', '하루 3회'],
      ['샤워하지 마세요', '1회 2정', '하루 3회'],
      isProhibited,
    )
    expect(result.pairs).toEqual([
      { left: '1회 2정', right: '1회 2정' },
      { left: '샤워 금지', right: '샤워하지 마세요' },
      { left: '하루 3회', right: '하루 3회' },
    ])
  })

  // 리뷰 판정 함수: 바뀐 지시가 같은 금지 여부끼리 짝지어지면(거짓 통과) 안 된다
  const reviewJudge = (clause: string): boolean =>
    /금지|마세요|말기|말고|안 ?됩니다|피하/.test(clause)
  const expectNoFalsePass = (result: ReturnType<typeof pairClauses>) => {
    expect(result.pairs.length + result.ambiguous.length).toBeGreaterThan(0)
    for (const pair of result.pairs) {
      expect(reviewJudge(pair.left)).not.toBe(reviewJudge(pair.right))
    }
  }

  it('붙여 쓴 «하지마세요»도 같은 행동 구절끼리 짝짓는다', () => {
    const result = pairClauses(
      ['샤워하지마세요', '운동하세요'],
      ['운동하지마세요', '샤워하세요'],
      reviewJudge,
    )
    expect(result.pairs).toEqual([
      { left: '샤워하지마세요', right: '샤워하세요' },
      { left: '운동하세요', right: '운동하지마세요' },
    ])
    expectNoFalsePass(result)
  })

  it('«마시지 마세요»와 «마시세요»가 같은 어간이 되어 거짓 통과하지 않는다', () => {
    const result = pairClauses(
      ['술 마시지 마세요', '물 마시세요'],
      ['물 마시지 마세요', '술 마시세요'],
      reviewJudge,
    )
    expectNoFalsePass(result)
  })

  it('«됩니다»를 공유해도 허용 구절끼리 짝짓지 않는다', () => {
    const result = pairClauses(
      ['샤워해도 됩니다', '운동하지 마세요'],
      ['운동해도 됩니다', '샤워하지 마세요'],
      reviewJudge,
    )
    expect(result.pairs).toEqual([
      { left: '샤워해도 됩니다', right: '샤워하지 마세요' },
      { left: '운동하지 마세요', right: '운동해도 됩니다' },
    ])
    expectNoFalsePass(result)
  })

  // G16: 순서로 짝지을 구절들의 금지 여부가 섞여 있으면 순서 짝짓기로 반전을 놓칠 수 있다
  it('순서로 짝지을 구절의 금지 여부가 섞여 있으면 왼쪽 구절을 모두 ambiguous로 둔다', () => {
    expect(
      pairClauses(['사과 금지', '라면 허용'], ['라면 금지', '사과 허용'], isProhibited),
    ).toEqual({
      pairs: [],
      ambiguous: ['사과 금지', '라면 허용'],
      ambiguousGroups: [{ left: ['사과 금지', '라면 허용'], right: ['라면 금지', '사과 허용'] }],
      unpairedLeft: [],
      unpairedRight: [],
    })
  })

  // G16 수정: 금지 구절 수가 다르면 어떻게 짝지어도 반전이 생기므로 순서로 짝짓는다
  it.each([
    ['왼쪽 모두 금지 ↔ 오른쪽 모두 허용', ['목욕 금지', '운동 금지'], ['샤워하세요', '걸으세요']],
    [
      '왼쪽 모두 허용 ↔ 오른쪽 모두 금지',
      ['목욕 가능', '운동 가능'],
      ['샤워하지 마세요', '걷지 마세요'],
    ],
    ['왼쪽은 섞였지만 금지 구절 수가 다름', ['사과 금지', '라면 허용'], ['라면 금지', '우유 금지']],
  ])('%s → 순서로 짝짓는다', (_label, left, right) => {
    expect(pairClauses(left, right, isProhibited)).toEqual({
      pairs: [
        { left: left[0], right: right[0] },
        { left: left[1], right: right[1] },
      ],
      ambiguous: [],
      ambiguousGroups: [],
      unpairedLeft: [],
      unpairedRight: [],
    })
  })

  it('금지 여부가 섞여도 순서로 짝지을 구절이 한쪽 1개면 지금처럼 짝짓는다', () => {
    expect(pairClauses(['라면 금지'], ['사과 허용', '우유 금지'], isProhibited)).toEqual({
      pairs: [{ left: '라면 금지', right: '사과 허용' }],
      ambiguous: [],
      ambiguousGroups: [],
      unpairedLeft: [],
      unpairedRight: ['우유 금지'],
    })
  })

  it('금지 여부가 섞인 순서 짝짓기에서 짝지을 수 없는 남은 구절은 짝 없음으로 남는다', () => {
    expect(
      pairClauses(
        ['사과 금지', '라면 허용', '우유 허용'],
        ['라면 금지', '사과 허용'],
        isProhibited,
      ),
    ).toEqual({
      pairs: [],
      ambiguous: ['사과 금지', '라면 허용'],
      ambiguousGroups: [{ left: ['사과 금지', '라면 허용'], right: ['라면 금지', '사과 허용'] }],
      unpairedLeft: ['우유 허용'],
      unpairedRight: [],
    })
  })

  it('점수로 짝지은 구절은 금지 여부 섞임 판정에 넣지 않는다', () => {
    expect(
      pairClauses(
        ['1회 2정', '샤워 금지', '하루 3회'],
        ['샤워하지 마세요', '1회 3정', '하루 2회'],
        isProhibited,
      ),
    ).toEqual({
      pairs: [
        { left: '1회 2정', right: '1회 3정' },
        { left: '샤워 금지', right: '샤워하지 마세요' },
        { left: '하루 3회', right: '하루 2회' },
      ],
      ambiguous: [],
      ambiguousGroups: [],
      unpairedLeft: [],
      unpairedRight: [],
    })
  })

  it('짝을 정하지 못한 판단마다 묶음(ambiguousGroups)을 왼쪽 구절 순서대로 돌려준다', () => {
    // 점수 단계에서 «샤워하세요»(오른쪽 2번째)를, 순서 단계에서 «김밥 금지»·«우동 허용»을 소비한다
    const result = pairClauses(
      ['샤워 금지', '샤워 허용', '라면 금지', '과자 허용'],
      ['김밥 금지', '샤워하세요', '우동 허용'],
      isProhibited,
    )
    expect(result.pairs).toEqual([])
    expect(result.ambiguous).toEqual(['샤워 금지', '샤워 허용', '라면 금지'])
    expect(result.ambiguousGroups).toEqual([
      { left: ['샤워 금지'], right: ['샤워하세요'] },
      { left: ['샤워 허용', '라면 금지'], right: ['김밥 금지', '우동 허용'] },
    ])
    expect(result.unpairedLeft).toEqual(['과자 허용'])
    expect(result.unpairedRight).toEqual([])
  })

  it('양쪽이 비면 모두 빈 목록이다', () => {
    expect(pairClauses([], [], isProhibited)).toEqual({
      pairs: [],
      ambiguous: [],
      ambiguousGroups: [],
      unpairedLeft: [],
      unpairedRight: [],
    })
  })

  it('입력 배열을 바꾸지 않는다', () => {
    const left = Object.freeze(['샤워 금지', '운동 금지'])
    const right = Object.freeze(['운동하지 마세요'])
    expect(() => pairClauses(left, right, isProhibited)).not.toThrow()
    expect(left).toEqual(['샤워 금지', '운동 금지'])
    expect(right).toEqual(['운동하지 마세요'])
  })
})
