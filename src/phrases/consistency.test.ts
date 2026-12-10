import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  checkExpectedPlaceholders,
  checkLanguageFiles,
  compareToContract,
  findEmptyValues,
  findUnknownCodes,
  flattenKeys,
  placeholders,
} from './consistency'
import {
  DEPARTMENT_CODES,
  EXPECTED_PLACEHOLDERS,
  FIXED_KEYS,
  LANG5,
  type Lang5,
  MEAL_CODES,
  type PlaceholderContract,
  UNIT_CODES,
} from './schema'
import { langPaths, remove, set, validFile, validFiles, withFixed } from './testFixtures'

const pathsOf = (issues: readonly { path: string }[]) => issues.map((issue) => issue.path)

describe('flattenKeys', () => {
  it('중첩 객체를 잎 값의 점 경로 목록으로 펼친다', () => {
    const obj = { a: 'x', b: { c: 'y', d: { e: 'z' } }, f: [1, 2] }
    expect(flattenKeys(obj)).toEqual(['a', 'b.c', 'b.d.e', 'f'])
  })

  it('빈 객체는 경로를 만들지 않고, 객체가 아닌 입력은 빈 목록이다', () => {
    expect(flattenKeys({ a: {} })).toEqual([])
    expect(flattenKeys(null)).toEqual([])
    expect(flattenKeys('text')).toEqual([])
    expect(flattenKeys([1])).toEqual([])
  })

  it('fixed를 펼치면 FIXED_KEYS와 같은 집합이다', () => {
    expect(new Set(flattenKeys(validFile('ko').fixed))).toEqual(new Set(FIXED_KEYS))
  })
})

describe('점·빈 키 처리(무예외 계약)', () => {
  it('flattenKeys는 점이나 빈 문자열이 든 키를 따옴표 경로로 펼쳐 정상 점 경로와 섞지 않는다', () => {
    expect(flattenKeys({ 'a.b': 'x', a: { b: 'y' }, '': 'z' })).toEqual(['["a.b"]', 'a.b', '[""]'])
    expect(flattenKeys({ m: { 'x.y': { z: 'v' } } })).toEqual(['m["x.y"].z'])
  })

  it('(a) ko fixed에 help.1345 키 객체가 있어도 예외 없이 ko 오류만 보고하고 다른 4개 언어는 valid다', () => {
    const raw = {
      ...validFiles(),
      ko: withFixed(validFile('ko'), { 'help.1345': { name: '{x}' } }),
    }
    const result = checkLanguageFiles(raw)
    expect(result.valid.ko).toBeUndefined()
    expect(result.errors.length).toBeGreaterThan(0)
    expect(result.errors.every((error) => error.lang === 'ko')).toBe(true)
    expect(pathsOf(result.errors)).toContain('fixed["help.1345"].name')
    for (const lang of LANG5.filter((other) => other !== 'ko')) {
      expect(result.valid[lang]).toBeDefined()
    }
  })

  it('(b) ko fixed의 중첩 menu.help 대신 평평한 "menu.help" 키를 두면 ko가 valid에서 빠진다', () => {
    const base = remove(validFile('ko'), 'fixed.menu.help')
    const ko = withFixed(base, { 'menu.help': 'x' })
    const result = checkLanguageFiles({ ...validFiles(), ko })
    expect(result.valid.ko).toBeUndefined()
    expect(pathsOf(result.errors)).toEqual(
      expect.arrayContaining(['fixed.menu.help', 'fixed["menu.help"]']),
    )
    expect(compareToContract(ko)).toEqual([
      { path: 'fixed.menu.help', kind: 'missing' },
      { path: 'fixed["menu.help"]', kind: 'extra' },
    ])
  })

  it('빈 키도 계약 위반으로 보고한다', () => {
    const result = checkLanguageFiles({
      ...validFiles(),
      en: withFixed(validFile('en'), { '': 'x' }),
    })
    expect(result.valid.en).toBeUndefined()
    expect(pathsOf(result.errors)).toContain('fixed[""]')
  })

  it('(c) checkExpectedPlaceholders는 education의 점 키에서도 예외를 던지지 않는다', () => {
    expect(checkExpectedPlaceholders({ education: { 'A.B': 'x' } }, EXPECTED_PLACEHOLDERS)).toEqual(
      [],
    )
    expect(
      checkExpectedPlaceholders({ education: { 'A.B': '{x}' } }, EXPECTED_PLACEHOLDERS),
    ).toEqual([
      { path: 'education["A.B"]', template: '["A.B"]', missing: [], extra: ['x'], malformed: [] },
    ])
  })
})

describe('compareToContract', () => {
  it('계약과 일치하는 파일은 차이가 없다', () => {
    expect(compareToContract(validFile('ko'))).toEqual([])
  })

  it.each([
    ['최상위', 'templates'],
    ['meta', 'meta.sources'],
    ['fixed', 'fixed.menu.help'],
    ['education', 'education.NO_STOP'],
    ['units', 'units.CAP'],
    ['slots', 'slots.bedtime'],
    ['meals', 'meals.EMPTY_STOMACH'],
    ['departments', 'departments.URO'],
    ['templates', 'templates.slotMeal'],
  ])('%s 영역의 빠진 키(%s)를 missing으로 보고한다', (_section, path) => {
    expect(compareToContract(remove(validFile('ko'), path))).toEqual([{ path, kind: 'missing' }])
  })

  it.each([
    ['최상위', 'extraTop'],
    ['meta', 'meta.author'],
    ['fixed', 'fixed.menu.settings'],
    ['education', 'education.NEW_CODE'],
    ['units', 'units.EXTRA'],
    ['slots', 'slots.dawn'],
    ['meals', 'meals.SNACK'],
    ['departments', 'departments.ER'],
    ['templates', 'templates.doseX'],
  ])('%s 영역의 추가 키(%s)를 extra로 보고한다', (_section, path) => {
    expect(compareToContract(set(validFile('ko'), path, 'x'))).toEqual([{ path, kind: 'extra' }])
  })

  it('fixed의 중간 객체가 문자열로 바뀌면 그 경로는 extra, 아래 키는 missing이다', () => {
    const issues = compareToContract(set(validFile('ko'), 'fixed.record', 'x'))
    expect(issues).toContainEqual({ path: 'fixed.record', kind: 'extra' })
    expect(issues).toContainEqual({ path: 'fixed.record.pain', kind: 'missing' })
  })

  it('객체가 아닌 입력은 예외 없이 최상위 키 전부를 missing으로 보고한다', () => {
    expect(compareToContract(null)).toHaveLength(8)
    expect(compareToContract([])).toHaveLength(8)
  })

  it('객체가 아닌 영역은 키 대조를 건너뛴다(구조 오류는 Zod가 보고)', () => {
    expect(compareToContract(set(validFile('ko'), 'units', 5))).toEqual([])
  })
})

describe('placeholders', () => {
  it('{name} 형태의 이름 집합을 추출한다', () => {
    const result = placeholders('Take {dose} {unit}, {dose} again ({slotMeals})')
    expect(result.names).toEqual(['dose', 'unit', 'slotMeals'])
    expect(result.malformed).toEqual([])
  })

  it('자리 표시자가 없으면 빈 집합이다', () => {
    expect(placeholders(', ')).toEqual({ names: [], malformed: [] })
  })

  it.each([
    ['공백 포함', 'x { name } y', '{ name }'],
    ['대문자 시작', 'x {Name} y', '{Name}'],
    ['이중 중괄호', 'x {{x}} y', '{{x}}'],
    ['빈 중괄호', 'x {} y', '{}'],
    ['짝 없는 여는 괄호', 'x {dose y', '{'],
    ['짝 없는 닫는 괄호', 'x dose} y', '}'],
  ])('형식 오류(%s)는 이름이 아니라 malformed로 보고한다', (_label, text, token) => {
    const result = placeholders(text)
    expect(result.names).toEqual([])
    expect(result.malformed).toContain(token)
  })
})

describe('checkExpectedPlaceholders', () => {
  it('정상 파일은 보고할 것이 없다', () => {
    expect(checkExpectedPlaceholders(validFile('en'), EXPECTED_PLACEHOLDERS)).toEqual([])
  })

  it('틀의 빠진 자리 표시자와 알 수 없는 자리 표시자를 함께 보고한다', () => {
    const file = set(
      validFile('en'),
      'templates.dose',
      'Take {dose} {unit} {freq} times a day ({slots}, {meal}) for {dayz} days.',
    )
    expect(checkExpectedPlaceholders(file, EXPECTED_PLACEHOLDERS)).toEqual([
      {
        path: 'templates.dose',
        template: 'dose',
        missing: ['days'],
        extra: ['dayz'],
        malformed: [],
      },
    ])
  })

  it('틀의 형식 오류 자리 표시자를 malformed로 보고한다', () => {
    const file = set(validFile('en'), 'templates.slotMeal', '{slot} { meal }')
    expect(checkExpectedPlaceholders(file, EXPECTED_PLACEHOLDERS)).toEqual([
      {
        path: 'templates.slotMeal',
        template: 'slotMeal',
        missing: ['meal'],
        extra: [],
        malformed: ['{ meal }'],
      },
    ])
  })

  it('빈 기대 집합(listSep)에 자리 표시자가 있으면 extra로 보고한다', () => {
    const file = set(validFile('en'), 'templates.listSep', '{sep}')
    expect(pathsOf(checkExpectedPlaceholders(file, EXPECTED_PLACEHOLDERS))).toEqual([
      'templates.listSep',
    ])
  })

  it('education·fixed 문장에 자리 표시자가 있으면 보고한다', () => {
    const file = set(
      set(validFile('en'), 'education.NO_ALCOHOL', 'No {drink}'),
      'fixed.help.119.name',
      '{{x}}',
    )
    const issues = checkExpectedPlaceholders(file, EXPECTED_PLACEHOLDERS)
    expect(issues).toContainEqual({
      path: 'education.NO_ALCOHOL',
      template: 'NO_ALCOHOL',
      missing: [],
      extra: ['drink'],
      malformed: [],
    })
    expect(issues).toContainEqual({
      path: 'fixed.help.119.name',
      template: 'help.119.name',
      missing: [],
      extra: [],
      malformed: ['{{x}}'],
    })
  })

  it.each([
    ['units.TAB', 'tablet(s) {extra}'],
    ['slots.morning', 'morning {x'],
    ['meals.AFTER_MEAL', '{{meal}}'],
    ['departments.IM', 'Internal {dept}'],
  ])('복용 문장·화면에 들어가는 사전 값 %s의 자리 표시자도 보고한다', (path, text) => {
    const file = set(validFile('en'), path, text)
    expect(pathsOf(checkExpectedPlaceholders(file, EXPECTED_PLACEHOLDERS))).toEqual([path])
  })

  it('문자열이 아니거나 빠진 틀, 객체가 아닌 입력은 예외 없이 건너뛴다', () => {
    const noTemplate = remove(validFile('en'), 'templates.dose')
    expect(checkExpectedPlaceholders(noTemplate, EXPECTED_PLACEHOLDERS)).toEqual([])
    const numberTemplate = set(validFile('en'), 'templates.dose', 3)
    expect(checkExpectedPlaceholders(numberTemplate, EXPECTED_PLACEHOLDERS)).toEqual([])
    expect(checkExpectedPlaceholders(undefined, EXPECTED_PLACEHOLDERS)).toEqual([])
    expect(checkExpectedPlaceholders({ templates: 1 }, EXPECTED_PLACEHOLDERS)).toEqual([])
  })
})

describe('findEmptyValues', () => {
  it('정상 파일은 빈 값이 없다', () => {
    expect(findEmptyValues(validFile('ko'))).toEqual([])
  })

  it('trim 결과가 빈 문자열인 값의 경로를 보고한다', () => {
    const file = set(set(validFile('ko'), 'education.NO_STOP', '  '), 'fixed.menu.help', '')
    expect(findEmptyValues(file)).toEqual(['fixed.menu.help', 'education.NO_STOP'])
  })

  it('빈 객체와 빈 배열을 보고한다', () => {
    const file = set(set(validFile('ko'), 'fixed.questions', {}), 'units', {})
    expect(findEmptyValues(file)).toEqual(['fixed.questions', 'units'])
  })

  it('배열 안의 빈 문자열을 인덱스 경로로 보고한다', () => {
    expect(findEmptyValues(set(validFile('zh'), 'meta.sources', ['AHRQ', ' ']))).toEqual([
      'meta.sources.1',
    ])
  })

  it('meta.sources 빈 배열은 허용한다', () => {
    expect(findEmptyValues(set(validFile('th'), 'meta.sources', []))).toEqual([])
  })

  it('객체가 아닌 입력은 빈 목록이다', () => {
    expect(findEmptyValues(null)).toEqual([])
    expect(findEmptyValues('')).toEqual([])
  })
})

describe('findUnknownCodes', () => {
  it('선언된 목록에 없는 코드만 중복 없이 순서대로 돌려준다', () => {
    expect(findUnknownCodes(['IM', 'ER', 'GS', 'ER', 'XX'], DEPARTMENT_CODES)).toEqual(['ER', 'XX'])
  })

  it('모두 선언되어 있으면 빈 목록이다', () => {
    expect(findUnknownCodes(['TAB', 'ML'], UNIT_CODES)).toEqual([])
    expect(findUnknownCodes([], MEAL_CODES)).toEqual([])
  })
})

describe('checkLanguageFiles', () => {
  const others = (lang: Lang5) => LANG5.filter((other) => other !== lang)

  it('정상 5개 언어는 오류 0건이고 valid에 5개가 있다', () => {
    const result = checkLanguageFiles(validFiles())
    expect(result.errors).toEqual([])
    expect(Object.keys(result.valid).sort()).toEqual([...LANG5].sort())
    expect(result.valid.en?.templates.listSep).toBe(', ')
  })

  it('구조 위반 언어(zh slots.noon 숫자)만 valid에서 빠지고 나머지 4개는 남는다', () => {
    const raw = { ...validFiles(), zh: set(validFile('zh'), 'slots.noon', 3) }
    const result = checkLanguageFiles(raw)
    expect(result.valid.zh).toBeUndefined()
    for (const lang of others('zh')) expect(result.valid[lang]).toBeDefined()
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toMatchObject({ lang: 'zh', path: 'slots.noon' })
    expect(result.errors[0]?.message).toEqual(expect.any(String))
  })

  it('ko 필수 키 누락(fixed.menu.help)은 ko 오류 하나뿐이고 다른 4개 언어는 valid다', () => {
    const raw = { ...validFiles(), ko: remove(validFile('ko'), 'fixed.menu.help') }
    const result = checkLanguageFiles(raw)
    expect(langPaths(result.errors)).toEqual([{ lang: 'ko', path: 'fixed.menu.help' }])
    expect(result.valid.ko).toBeUndefined()
    for (const lang of others('ko')) {
      expect(result.valid[lang]).toBeDefined()
      expect(result.errors.filter((error) => error.lang === lang)).toHaveLength(0)
    }
  })

  it.each([
    ['ko', 'templates.doseX'],
    ['ko', 'units.EXTRA'],
    ['en', 'extraTop'],
    ['th', 'templates.doseX'],
  ] as const)('%s에만 있는 추가 키 %s는 그 언어·경로 하나만 보고된다', (lang, path) => {
    const raw = { ...validFiles(), [lang]: set(validFile(lang), path, 'x') }
    const result = checkLanguageFiles(raw)
    expect(langPaths(result.errors)).toEqual([{ lang, path }])
    expect(result.valid[lang]).toBeUndefined()
    for (const other of others(lang)) expect(result.valid[other]).toBeDefined()
  })

  it('en 자리에 ko 파일이 들어가면(meta.lang 불일치) en만 meta.lang으로 보고하고 valid에서 뺀다', () => {
    const raw = { ...validFiles(), en: validFile('ko') }
    const result = checkLanguageFiles(raw)
    expect(langPaths(result.errors)).toEqual([{ lang: 'en', path: 'meta.lang' }])
    expect(result.errors[0]?.message).toMatch(/en/)
    expect(result.valid.en).toBeUndefined()
    for (const lang of others('en')) expect(result.valid[lang]).toBeDefined()
  })

  it('en units.TAB 값에 자리 표시자가 있으면 en·units.TAB을 보고하고 valid에서 뺀다', () => {
    const raw = { ...validFiles(), en: set(validFile('en'), 'units.TAB', 'tablet(s) {extra}') }
    const result = checkLanguageFiles(raw)
    expect(langPaths(result.errors)).toEqual([{ lang: 'en', path: 'units.TAB' }])
    expect(result.valid.en).toBeUndefined()
  })

  it('en templates.dose에 {days} 대신 {dayz}가 있으면 en·templates.dose를 보고한다', () => {
    const raw = {
      ...validFiles(),
      en: set(
        validFile('en'),
        'templates.dose',
        'Take {dose} {unit} {freq} times a day ({slots}, {meal}) for {dayz} days.',
      ),
    }
    const result = checkLanguageFiles(raw)
    expect(langPaths(result.errors)).toEqual([{ lang: 'en', path: 'templates.dose' }])
    expect(result.errors[0]?.message).toMatch(/days/)
    expect(result.valid.en).toBeUndefined()
  })

  it('5개 언어가 모두 같은 잘못된 templates.dose({meal} 없음)를 가지면 5개 모두 보고한다', () => {
    const broken = 'Take {dose} {unit} {freq} times a day ({slots}) for {days} days.'
    const raw = Object.fromEntries(
      LANG5.map((lang) => [lang, set(validFile(lang), 'templates.dose', broken)]),
    ) as Record<Lang5, unknown>
    const result = checkLanguageFiles(raw)
    expect(result.valid).toEqual({})
    expect(langPaths(result.errors)).toEqual(
      LANG5.map((lang) => ({ lang, path: 'templates.dose' })),
    )
  })

  it('vi education.NO_STOP 누락과 빈 값은 각 경로로 보고된다', () => {
    const missing = checkLanguageFiles({
      ...validFiles(),
      vi: remove(validFile('vi'), 'education.NO_STOP'),
    })
    expect(langPaths(missing.errors)).toEqual([{ lang: 'vi', path: 'education.NO_STOP' }])
    const empty = checkLanguageFiles({
      ...validFiles(),
      vi: set(validFile('vi'), 'education.NO_STOP', ' '),
    })
    expect(langPaths(empty.errors)).toEqual([{ lang: 'vi', path: 'education.NO_STOP' }])
    expect(empty.valid.vi).toBeUndefined()
  })

  it('Zod의 unrecognized_keys는 키마다 <부모>.<키>로 펼친다', () => {
    const raw = {
      ...validFiles(),
      ko: set(set(validFile('ko'), 'templates.doseX', 'x'), 'templates.doseY', 'y'),
    }
    expect(pathsOf(checkLanguageFiles(raw).errors)).toEqual(['templates.doseX', 'templates.doseY'])
  })

  it('같은 (lang, path) 오류가 Zod와 계약 대조 양쪽에서 나와도 한 번만 보고한다', () => {
    // meta.sources 누락: Zod(invalid_type)와 compareToContract(missing)가 모두 잡는다
    const raw = { ...validFiles(), ko: remove(validFile('ko'), 'meta.sources') }
    const result = checkLanguageFiles(raw)
    expect(langPaths(result.errors)).toEqual([{ lang: 'ko', path: 'meta.sources' }])
  })

  it('객체가 아니거나 빠진 원본도 예외 없이 그 언어 오류로 보고한다', () => {
    const raw = { ...validFiles(), en: 'not-json-object', th: undefined }
    const result = checkLanguageFiles(raw)
    expect(result.valid.en).toBeUndefined()
    expect(result.valid.th).toBeUndefined()
    expect(result.valid.ko).toBeDefined()
    expect(new Set(result.errors.map((error) => error.lang))).toEqual(new Set(['en', 'th']))
    expect(result.errors.every((error) => error.message.length > 0)).toBe(true)
  })

  it('raw 자체가 객체가 아니어도 예외 없이 5개 언어 오류를 돌려준다', () => {
    const result = checkLanguageFiles(null as unknown as Record<Lang5, unknown>)
    expect(result.valid).toEqual({})
    expect(new Set(result.errors.map((error) => error.lang))).toEqual(new Set(LANG5))
  })

  it('계약 검사 함수는 언어 파일 하나만 인자로 받는다(다른 언어를 기준으로 쓰지 않음)', () => {
    expectTypeOf(compareToContract).parameters.toEqualTypeOf<[file: unknown]>()
    expectTypeOf(findEmptyValues).parameters.toEqualTypeOf<[file: unknown]>()
    expectTypeOf(checkExpectedPlaceholders).parameters.toEqualTypeOf<
      [file: unknown, expected: PlaceholderContract]
    >()
  })
})
