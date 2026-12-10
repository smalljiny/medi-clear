import { describe, expect, it } from 'vitest'
import type { CheckResult, Lang, Reason, RuleId, Sentence } from '../domain/index.ts'
import { type CheckState, checkStageA, checkStageB } from './index.ts'
import { createProhibitionJudge } from './negation.ts'

// 테스트용 free 문장. 기본은 번역·역번역 성공(ok)이고 역번역은 최종 한국어와 같다.
// backTranslated에 null을 주면 역번역 필드를 두지 않는다
function free(
  ko: string,
  translated: string | undefined,
  backTranslated: string | null | undefined = ko,
  overrides: Partial<Sentence> = {},
): Sentence {
  return {
    id: 's1',
    section: 'dont',
    ko,
    evidence: { type: 'memo', lines: [0] },
    kind: 'free',
    ...(translated === undefined ? {} : { translated }),
    ...(backTranslated === undefined || backTranslated === null ? {} : { backTranslated }),
    aiTranslated: true,
    status: 'pass',
    reasons: [],
    translateState: 'ok',
    confirmed: false,
    ...overrides,
  }
}

function state(sentences: Sentence[], lang: Lang = 'en', memo = '메모'): CheckState {
  return {
    input: {
      lang,
      memo,
      wardPhone: '02-000-0000',
      dischargeDate: '2026-12-10',
      checkedCodes: [],
      meds: [],
    },
    sentences,
    removed: [],
    results: [],
  }
}

// 문장 하나를 단계 B로 검사하고 그 결과를 돌려준다
function check(sentence: Sentence, lang: Lang = 'en'): CheckResult {
  const { results } = checkStageB(state([sentence], lang), sentence.id)
  const [result] = results
  if (result === undefined) throw new Error('결과 없음')
  return result
}

const rules = (reasons: readonly Reason[]): RuleId[] => reasons.map((reason) => reason.rule)

function expectRed(result: CheckResult, rule: RuleId): void {
  expect(rules(result.reasons)).toContain(rule)
  expect(result.status).toBe('red')
}

function expectPass(result: CheckResult): void {
  expect(result.reasons).toEqual([])
  expect(result.status).toBe('pass')
}

// 중첩 객체까지 얼린다
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

const Y5_BACK: Reason = {
  rule: 'Y5',
  message: '역번역 없음 — 금지 표현·숫자 순서 검사 못 함',
  field: 'backTranslated',
}
const Y5_FORWARD: Reason = {
  rule: 'Y5',
  message: '번역 없음 — 다시 번역 필요',
  field: 'translated',
}

describe('checkStageB — R2t 번역문 숫자(다중집합)', () => {
  it('값이 같으면 순서가 달라도 통과한다', () => {
    expectPass(
      check(free('하루 3회 2정씩 7일 동안 드세요', 'Take 2 tablets 3 times a day for 7 days')),
    )
  })

  it('태국 숫자 번역문도 정규화해 비교한다', () => {
    expectPass(check(free('하루 3회 2정씩 드세요', 'ครั้งละ ๒ เม็ด วันละ ๓ ครั้ง'), 'th'))
  })

  it('값이 다르면 빨강이고 사유에 field translated를 단다', () => {
    const result = check(free('하루 3회 드세요', 'Take 4 times a day'))
    expectRed(result, 'R2t')
    expect(result.reasons.find((reason) => reason.rule === 'R2t')?.field).toBe('translated')
  })

  it('번역문에 숫자가 빠져도 빨강이다', () => {
    expectRed(check(free('7일 동안 샤워하지 마세요', 'Do not shower')), 'R2t')
  })

  it.each([
    ['«9시 30분» ↔ «9:30 a.m.»', 'en', '9시 30분에 드세요', 'Take at 9:30 a.m.'],
    ['«9시 30분» ↔ «9点30分»', 'zh', '9시 30분에 드세요', '9点30分服用'],
    ['«9시» ↔ «9:00»', 'en', '9시에 드세요', 'Take at 9:00'],
    ['«9시» ↔ «9 a.m.»', 'en', '9시에 드세요', 'Take at 9 a.m.'],
    ['«12월 3일» ↔ «December 3»(월·일을 값으로 펼침)', 'en', '12월 3일에 오세요', 'Come on 12/3'],
  ] as const)('시각·날짜 값을 펼쳐 비교한다(G15): %s', (_name, lang, ko, translated) => {
    expectPass(check(free(ko, translated), lang))
  })

  it('시각이 다르면 빨강이다', () => {
    expectRed(check(free('9시에 드세요', 'Take at 10:00')), 'R2t')
  })

  it('정규화 불가 숫자는 EXC "숫자 비교 불가 (R2t)" 노랑이다', () => {
    const result = check(free('하루 3회 드세요', 'Take 3 times a day (Ⅳ)'))
    expect(result.reasons).toEqual([
      { rule: 'EXC', message: '숫자 비교 불가 (R2t)', field: 'translated' },
    ])
    expect(result.status).toBe('yellow')
  })

  describe('언어별 숫자 읽기(G18)', () => {
    it('vi «38,5» ↔ «38.5도» 통과', () => {
      expectPass(check(free('열이 38.5도 넘으면 오세요', 'Nếu sốt trên 38,5 độ'), 'vi'))
    })

    it('vi «0.125 mg» ↔ «125mg»는 빨강이다(0으로 시작하면 소수)', () => {
      expectRed(check(free('125mg 복용하세요', 'Uống 0.125 mg'), 'vi'), 'R2t')
    })

    it('vi «1.000»은 1000으로 읽는다', () => {
      expectPass(check(free('물을 1000mL 드세요', 'Uống 1.000 ml nước'), 'vi'))
    })

    it('vi 값이 다르면 빨강이다', () => {
      expectRed(check(free('열이 38.5도 넘으면 오세요', 'Nếu sốt trên 39,5 độ'), 'vi'), 'R2t')
    })

    it('zh «一天三次» ↔ «하루 3번» 통과', () => {
      expectPass(check(free('하루 3번 드세요', '一天三次'), 'zh'))
    })

    it('zh «一次两片» ↔ «1회 2정» 통과(一次의 一은 필수 값 1로 한국어 1과 맞는다)', () => {
      expectPass(check(free('1회 2정 드세요', '一次两片'), 'zh'))
    })

    it('zh «一天一次» ↔ «하루 1회» 통과(一天은 선택 값, 一次는 필수 값)', () => {
      expectPass(check(free('하루 1회 드세요', '一天一次'), 'zh'))
    })

    // 一次의 一은 선택 값이 아니므로 역번역이 없어도(backFailed) 빨강이다
    it.each(['ok', 'backFailed'] as const)(
      'zh «两周一次» ↔ «2주»는 빨강이다(translateState %s)',
      (translateState) => {
        expectRed(check({ ...free('2주 동안 드세요', '两周一次'), translateState }, 'zh'), 'R2t')
      },
    )

    it('zh 아라비아 숫자 1이 빠지면 빨강이다', () => {
      expectRed(check(free('하루 1번 2정 드세요', '每天2片'), 'zh'), 'R2t')
    })

    it('zh 아라비아 숫자 1이 더해져도 빨강이다', () => {
      expectRed(check(free('2정 드세요', '每天1次，每次2片'), 'zh'), 'R2t')
    })

    it('en의 한자 一은 선택 값이 아니다', () => {
      expectRed(check(free('하루 3번 드세요', '一天三次'), 'en'), 'R2t')
    })
  })
})

describe('checkStageB — R2b 역번역 숫자(구절별 순서)', () => {
  const translated = '1 time 2 tablets, 3 times a day'

  it('역번역 숫자가 구절별로 같으면 통과한다', () => {
    expectPass(check(free('1회 2정, 하루 3회', translated, '1회 2정, 하루 3회')))
  })

  it('«1회 2정, 하루 3회» ↔ «1회 3정, 하루 2회»는 빨강이고 field backTranslated를 단다', () => {
    const result = check(free('1회 2정, 하루 3회', translated, '1회 3정, 하루 2회'))
    expectRed(result, 'R2b')
    expect(rules(result.reasons)).not.toContain('R2t')
    expect(result.reasons.find((reason) => reason.rule === 'R2b')?.field).toBe('backTranslated')
  })

  it('숫자가 있는 짝 없는 최종 한국어 구절은 빨강이다', () => {
    expectRed(
      check(free('하루 3회 드세요, 7일 동안', '3 times a day for 7 days', '하루 3회 드세요')),
      'R2b',
    )
  })

  it('숫자가 있는 짝 없는 역번역 구절은 빨강이다', () => {
    expectRed(check(free('하루 3회 드세요', '3 times a day', '하루 3회 드세요, 2주 동안')), 'R2b')
  })

  it('단위만 빠진 역번역(값은 같음)은 통과한다', () => {
    expectPass(check(free('열이 38도 넘으면 오세요', 'above 38', '열이 38 넘으면 오세요')))
  })

  it('정규화 불가 숫자는 EXC "숫자 비교 불가 (R2b)"이다', () => {
    const result = check(free('하루 3회 드세요', '3 times a day', '하루 3회 Ⅳ 드세요'))
    expect(result.reasons).toContainEqual({
      rule: 'EXC',
      message: '숫자 비교 불가 (R2b)',
      field: 'backTranslated',
    })
    expect(rules(result.reasons)).not.toContain('R2b')
    expect(result.status).toBe('yellow')
  })
})

describe('checkStageB — R2b 짝을 정하지 못한 구절의 숫자(ambiguous)', () => {
  const ko = '3일간 샤워하지 마세요. 7일 후 외래에 오세요.'
  const translated = 'Do not shower for 3 days. Come to the clinic after 7 days.'
  const Y7_AMBIGUOUS: Reason = {
    rule: 'Y7',
    message: '지시 대응 불명확 — 확인 필요',
    field: 'backTranslated',
  }

  it('짝을 정하지 못한 구절끼리 숫자 순서가 뒤바뀌면 R2b 빨강이고 Y7도 남긴다', () => {
    const result = check(free(ko, translated, '7일간 씻지 마세요. 3일 후 병원에 방문하세요.'))
    expectRed(result, 'R2b')
    expect(rules(result.reasons)).not.toContain('R2t')
    expect(result.reasons).toContainEqual(Y7_AMBIGUOUS)
    expect(result.reasons.filter((reason) => reason.rule === 'R2b')).toHaveLength(1)
    expect(result.reasons.find((reason) => reason.rule === 'R2b')?.field).toBe('backTranslated')
  })

  it('짝을 정하지 못한 구절끼리 숫자가 순서까지 같으면 R2b 없이 Y7만 남는다', () => {
    const result = check(free(ko, translated, '3일간 씻지 마세요. 7일 후 병원에 방문하세요.'))
    expect(result.reasons).toEqual([Y7_AMBIGUOUS])
    expect(result.status).toBe('yellow')
  })

  it('짝을 정하지 못한 구절에서도 한쪽에만 단위가 빠진 같은 값은 인정한다', () => {
    const result = check(free(ko, translated, '3 동안 씻지 마세요. 7일 후 병원에 방문하세요.'))
    expect(result.reasons).toEqual([Y7_AMBIGUOUS])
  })

  it('짝을 정하지 못한 구절에 정규화 불가 숫자가 있으면 EXC "숫자 비교 불가 (R2b)"를 더한다', () => {
    const result = check(free(ko, translated, '3일간 씻지 마세요. 7일 후 Ⅳ 병원에 방문하세요.'))
    expect(result.reasons).toContainEqual({
      rule: 'EXC',
      message: '숫자 비교 불가 (R2b)',
      field: 'backTranslated',
    })
    expect(rules(result.reasons)).not.toContain('R2b')
  })

  it('오른쪽 동점 후보가 갈려 대응 역번역 구절이 없으면 묶음 비교를 하지 않는다', () => {
    // «샤워 3일 하지 마세요»의 동점 후보(금지·허용)가 갈려 역번역 구절은 소비되지 않고 짝 없음으로 남는다
    const result = check(
      free('샤워 3일 하지 마세요', 'No shower 3 days', '샤워 3일 금지, 샤워 3일 허용'),
    )
    expect(result.reasons).toContainEqual(Y7_AMBIGUOUS)
    const messages = result.reasons.map((reason) => reason.message)
    expect(messages.some((message) => message.includes('짝을 정하지 못한 구절'))).toBe(false)
    expect(messages.some((message) => message.includes('«»'))).toBe(false)
  })

  it('점수 동점으로 짝 없이 소비된 역번역 구절의 숫자가 다르면 R2b 빨강이다', () => {
    // 왼쪽 동점 후보(샤워 금지 3일·샤워 허용)의 금지 여부가 달라 «샤워하세요 5일»이 짝 없이 소비된다
    const result = check(free('샤워 금지 3일, 샤워 허용', 'No shower 3 days', '샤워하세요 5일'))
    expectRed(result, 'R2b')
    expect(result.reasons).toContainEqual(Y7_AMBIGUOUS)
  })
})

describe('checkStageB — R3b 역번역 금지 표현(구절별)', () => {
  it('구절별 금지 여부가 같으면 통과한다', () => {
    expectPass(check(free('샤워하지 말고, 걷기는 하세요', 'No shower, walking is ok')))
  })

  it('«샤워하지 말고, 걷기는 하세요» ↔ «샤워하고, 걷기는 하지 마세요»는 빨강이다', () => {
    const result = check(
      free('샤워하지 말고, 걷기는 하세요', 'No shower, walk', '샤워하고, 걷기는 하지 마세요'),
    )
    expectRed(result, 'R3b')
    expect(rules(result.reasons).filter((rule) => rule === 'R3b')).toHaveLength(2)
    expect(result.reasons.every((reason) => reason.field === 'backTranslated')).toBe(true)
  })

  it('«걷기 허용, 샤워 금지» ↔ «걷기 허용»은 빨강이다(금지 구절이 사라짐)', () => {
    expectRed(check(free('걷기 허용, 샤워 금지', 'Walking ok, no shower', '걷기 허용')), 'R3b')
  })

  it('역번역에 새 금지 구절이 생기면 빨강이다', () => {
    expectRed(check(free('걷기 허용', 'Walking ok', '걷기 허용, 샤워 금지')), 'R3b')
  })

  it('금지 표지·숫자 없는 짝 없는 최종 한국어 구절은 Y7 노랑이다', () => {
    const result = check(free('걷기 허용, 물 많이 드세요', 'Walk, drink water', '걷기 허용'))
    expect(result.reasons).toEqual([
      { rule: 'Y7', message: '지시 누락·추가 의심 — 확인 필요', field: 'backTranslated' },
    ])
    expect(result.status).toBe('yellow')
  })

  it('금지 표지·숫자 없는 짝 없는 역번역 구절도 Y7 노랑이다', () => {
    const result = check(free('걷기 허용', 'Walk', '걷기 허용, 물 많이 드세요'))
    expect(result.reasons).toEqual([
      { rule: 'Y7', message: '지시 누락·추가 의심 — 확인 필요', field: 'backTranslated' },
    ])
    expect(result.status).toBe('yellow')
  })

  it('짝을 정할 수 없으면 Y7 "지시 대응 불명확" 노랑이다', () => {
    const result = check(
      free('라면 금지, 사과 허용', 'No ramen, apples ok', '사과 금지, 라면 허용'),
    )
    expect(result.reasons).toContainEqual({
      rule: 'Y7',
      message: '지시 대응 불명확 — 확인 필요',
      field: 'backTranslated',
    })
  })

  it('금지 여부를 판정할 수 없으면 EXC "금지 표현 비교 불가 (R3b)"이다', () => {
    const sentence = free('샤워하지 마세요', 'No shower')
    const { results } = checkStageB(state([sentence]), 's1', {
      judge: createProhibitionJudge({}),
    })
    expect(results[0]?.reasons).toContainEqual({
      rule: 'EXC',
      message: '금지 표현 비교 불가 (R3b)',
      field: 'backTranslated',
    })
    expect(results[0]?.status).toBe('yellow')
  })
})

describe('checkStageB — R3b 리뷰 재현 사례(HIGH 1·2)', () => {
  it('최종 «샤워하세요» ↔ 역번역 «샤워하면 안 돼요»는 R3b 빨강이다', () => {
    expectRed(check(free('샤워하세요', 'Take a shower', '샤워하면 안 돼요')), 'R3b')
  })

  it('최종 «음주, 흡연은 하지 마세요» ↔ 역번역 «음주는 해도 됩니다. 흡연은 하지 마세요.»는 R3b 빨강이다', () => {
    expectRed(
      check(
        free(
          '음주, 흡연은 하지 마세요',
          'No drinking or smoking',
          '음주는 해도 됩니다. 흡연은 하지 마세요.',
        ),
      ),
      'R3b',
    )
  })

  it('나열을 그대로 옮긴 역번역은 통과한다', () => {
    expectPass(
      check(
        free('음주, 흡연은 하지 마세요', 'No drinking or smoking', '음주, 흡연은 하지 마세요.'),
      ),
    )
  })
})

describe('checkStageB — 구절 나누기에도 주입한 금지 판정을 쓴다', () => {
  it('주입한 판정으로 금지인 뒤 구절에 맨 명사구를 붙인다', () => {
    const judge = createProhibitionJudge({ markers: ['허용', '마세요'], exceptions: [] })
    const sentence = free(
      '음주, 흡연 허용',
      'Drinking and smoking allowed',
      '음주는 괜찮습니다. 흡연은 마세요.',
    )
    const [result] = checkStageB(state([sentence]), sentence.id, { judge }).results
    expect(result?.status).toBe('red')
    expect(rules(result?.reasons ?? [])).toContain('R3b')
  })
})

describe('checkStageB — 금지 여부 불명 구절(조사 없는 명사 나열)', () => {
  it('최종 «짠 음식, 술은 드시지 마세요» ↔ 역번역 «짠 음식은 드셔도 됩니다. …»는 Y7 노랑이다', () => {
    const result = check(
      free(
        '짠 음식, 술은 드시지 마세요',
        'No salty food or alcohol',
        '짠 음식은 드셔도 됩니다. 술은 드시지 마세요.',
      ),
    )
    expect(result.status).toBe('yellow')
    expect(rules(result.reasons)).toContain('Y7')
    expect(result.reasons.every((reason) => reason.field === 'backTranslated')).toBe(true)
  })

  it('역번역 쪽 불명 구절은 상대가 금지여도 통과가 아니라 Y7 노랑이다', () => {
    const result = check(
      free(
        '짠 음식은 피하세요. 음주 금지.',
        'Avoid salty food. No drinking.',
        '짠 음식, 음주 금지',
      ),
    )
    expect(result.status).toBe('yellow')
    expect(rules(result.reasons)).toContain('Y7')
  })
})

describe('checkStageB — 검사 중 예외', () => {
  it('판정 함수가 던지면 R2b·R3b가 field를 단 EXC가 되고, 다시 불러도 겹치지 않는다', () => {
    const judge = (): never => {
      throw new Error('boom')
    }
    const input = state([free('샤워하지 마세요', 'No shower')])
    const once = checkStageB(input, 's1', { judge })
    expect(once.results[0]?.reasons).toEqual([
      { rule: 'EXC', message: '검사 중 예외 (R2b)', field: 'backTranslated' },
      { rule: 'EXC', message: '검사 중 예외 (R3b)', field: 'backTranslated' },
    ])
    const twice = checkStageB(once.state, 's1', { judge })
    expect(twice.results[0]?.reasons).toEqual(once.results[0]?.reasons)
  })
})

describe('checkStageB — translateState별 검사(spec §3.4)', () => {
  it('ok: R2t·R2b·R3b를 모두 실행한다', () => {
    const result = check(
      free('1회 2정, 샤워 금지', '1 time 3 tablets, no shower', '1회 3정, 샤워하세요'),
    )
    expect(rules(result.reasons)).toEqual(expect.arrayContaining(['R2t', 'R2b', 'R3b']))
    expect(result.status).toBe('red')
  })

  it('backFailed: R2t만 실행하고 Y5 사유를 더하며, 빨강이 없으면 노랑이다', () => {
    const result = check(
      free('1회 2정, 샤워 금지', '1 time 2 tablets, no shower', '1회 3정, 샤워하세요', {
        translateState: 'backFailed',
      }),
    )
    expect(result.reasons).toEqual([Y5_BACK])
    expect(result.status).toBe('yellow')
  })

  it('backFailed: R2t 빨강이 있으면 빨강이다', () => {
    const result = check(
      free('하루 3회 드세요', 'Take 4 times a day', undefined, { translateState: 'backFailed' }),
    )
    expectRed(result, 'R2t')
    expect(result.reasons).toContainEqual(Y5_BACK)
  })

  it('forwardFailed: 검사를 하지 않고 Y5 노랑이다', () => {
    const result = check(
      free('하루 3회 드세요', 'Take 4 times a day', '하루 4회 드세요', {
        translateState: 'forwardFailed',
      }),
    )
    expect(result.reasons).toEqual([Y5_FORWARD])
    expect(result.status).toBe('yellow')
  })

  it('ok인데 번역문이 없으면 forwardFailed처럼 Y5만 둔다', () => {
    expect(check(free('하루 3회 드세요', undefined)).reasons).toEqual([Y5_FORWARD])
  })

  it.each(['', '   '])(
    'ok인데 번역문이 빈 글(%j)이면 forwardFailed처럼 Y5만 둔다',
    (translated) => {
      expect(check(free('하루 3회 드세요', translated)).reasons).toEqual([Y5_FORWARD])
    },
  )

  it.each(['', '  \n'])('ok인데 역번역이 빈 글(%j)이면 backFailed처럼 R2t와 Y5를 둔다', (back) => {
    const result = check(free('하루 3회 드세요', 'Take 3 times a day', back))
    expect(result.reasons).toEqual([Y5_BACK])
    expect(result.status).toBe('yellow')
  })

  it('ok인데 역번역이 없으면 backFailed처럼 R2t와 Y5를 둔다', () => {
    const result = check(free('하루 3회 드세요', 'Take 4 times a day', null))
    expect(rules(result.reasons)).toEqual(['R2t', 'Y5'])
    expect(result.reasons).toContainEqual(Y5_BACK)
  })

  it.each([
    ['notNeeded 문장', [free('샤워 금지', undefined, undefined, { translateState: 'notNeeded' })]],
    [
      'free가 아닌 문장',
      [free('술을 마시지 마세요.', undefined, undefined, { kind: 'phrase', code: 'NO_ALCOHOL' })],
    ],
    ['없는 sentenceId', [free('샤워 금지', 'No shower', undefined, { id: 'other' })]],
  ])('%s는 상태를 그대로 두고 results: []를 돌려준다', (_name, sentences) => {
    const input = state(sentences)
    const output = checkStageB(input, 's1')
    expect(output.state).toBe(input)
    expect(output.results).toEqual([])
  })
})

describe('checkStageB — 단계 A 사유 병합과 다시 부르기(G5)', () => {
  // 메모 «샤워 금지»를 «샤워하세요»로 정리한 문장: 단계 A R3m 빨강
  function stageARed(translateState: Sentence['translateState']): CheckState {
    const sentence = free('샤워하세요', undefined, undefined, { translateState })
    return checkStageA(state([sentence], 'en', '샤워 금지')).state
  }

  it('단계 A R3m 빨강 문장에 forwardFailed 단계 B → 빨강 유지, R3m 사유가 남는다', () => {
    const before = stageARed('forwardFailed')
    expect(before.sentences[0]?.status).toBe('red')
    const { state: after, results } = checkStageB(before, 's1')
    expect(results[0]?.status).toBe('red')
    expect(rules(results[0]?.reasons ?? [])).toEqual(['R3m', 'Y5'])
    expect(after.sentences[0]?.status).toBe('red')
    expect(rules(after.sentences[0]?.reasons ?? [])).toEqual(['R3m', 'Y5'])
  })

  it('두 번 불러도 단계 B 사유가 겹치지 않는다', () => {
    const once = checkStageB(stageARed('forwardFailed'), 's1')
    const twice = checkStageB(once.state, 's1')
    expect(twice.results).toEqual(once.results)
    expect(twice.state.sentences[0]?.reasons).toEqual(once.state.sentences[0]?.reasons)
  })

  it('번역을 고쳐 다시 부르면 이전 단계 B 사유만 지우고 단계 A 사유는 남긴다', () => {
    const base = state([free('하루 3회 드세요', 'Take 4 times a day')])
    const withStageA: CheckState = {
      ...base,
      sentences: base.sentences.map((s) => ({
        ...s,
        reasons: [{ rule: 'Y7', message: '지시 누락·추가 의심 — 확인 필요' }],
        status: 'yellow',
      })),
    }
    const first = checkStageB(withStageA, 's1')
    expect(rules(first.results[0]?.reasons ?? [])).toEqual(['Y7', 'R2t'])
    const fixed: CheckState = {
      ...first.state,
      sentences: first.state.sentences.map((s) => ({ ...s, translated: 'Take 3 times a day' })),
    }
    const second = checkStageB(fixed, 's1')
    expect(second.results[0]?.reasons).toEqual([
      { rule: 'Y7', message: '지시 누락·추가 의심 — 확인 필요' },
    ])
    expect(second.results[0]?.status).toBe('yellow')
  })

  it('state.results에서 같은 문장의 이전 결과를 교체하고 다른 대상 결과는 그대로 둔다', () => {
    const other: CheckResult = { target: { kind: 'med', index: 0 }, status: 'pass', reasons: [] }
    const old: CheckResult = { target: { kind: 'sentence', id: 's1' }, status: 'pass', reasons: [] }
    const input: CheckState = {
      ...state([free('하루 3회 드세요', 'Take 4 times a day')]),
      results: [old, other],
    }
    const { state: after, results } = checkStageB(input, 's1')
    expect(after.results).toEqual([results[0], other])
    expect(after.results[0]?.status).toBe('red')
  })

  it('다른 문장은 바꾸지 않는다', () => {
    const otherSentence = free('샤워 금지', 'Take 9', undefined, { id: 's2' })
    const input = state([free('하루 3회 드세요', 'Take 3 times a day'), otherSentence])
    const { state: after } = checkStageB(input, 's1')
    expect(after.sentences[1]).toBe(otherSentence)
  })

  it('입력 상태를 바꾸지 않는다', () => {
    const input = deepFreeze(state([free('하루 3회 드세요', 'Take 4 times a day')]))
    const snapshot = structuredClone(input)
    expect(() => checkStageB(input, 's1')).not.toThrow()
    expect(input).toEqual(snapshot)
  })

  it('위반이 없으면 단계 B 결과는 pass이고 문장 status도 맞춘다', () => {
    const { state: after, results } = checkStageB(
      state([free('하루 3회 드세요', 'Take 3 times a day', undefined, { status: 'red' })]),
      's1',
    )
    expect(results[0]?.status).toBe('pass')
    expect(after.sentences[0]?.status).toBe('pass')
  })
})

describe('checkStageB — PR 리뷰 HIGH 4: vi «0,125»·정수부 없는 소수', () => {
  it('backFailed «125mg 복용하세요» ↔ «Uống 0,125mg»는 R2t 빨강이다', () => {
    const result = check(
      free('125mg 복용하세요', 'Uống 0,125mg', undefined, { translateState: 'backFailed' }),
      'vi',
    )
    expectRed(result, 'R2t')
  })

  it('«0.125mg 복용하세요» ↔ «Uống 0,125mg»는 R2t가 아니다', () => {
    const result = check(
      free('0.125mg 복용하세요', 'Uống 0,125mg', undefined, { translateState: 'backFailed' }),
      'vi',
    )
    expect(rules(result.reasons)).not.toContain('R2t')
    expect(result.status).not.toBe('red')
  })

  it('«0.5정 드세요» ↔ «Take .5 tablet»는 R2t가 아니고, «5정 드세요»면 R2t 빨강이다', () => {
    expectPass(check(free('0.5정 드세요', 'Take .5 tablet')))
    expectRed(check(free('5정 드세요', 'Take .5 tablet', '5정 드세요')), 'R2t')
  })

  it('역번역 «.5정 드세요»는 0.5로 읽는다(R2b)', () => {
    expectPass(check(free('0.5정 드세요', 'Take 0.5 tablet', '.5정 드세요')))
  })
})
