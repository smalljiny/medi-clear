import { describe, expect, it } from 'vitest'
import { type Medication, MedicationSchema } from '../domain/medication'
import { parseKrCore } from './krcore'

// KR Core 공식 예시 02와 같은 URL·코드 체계
const INGREDIENT_URL =
  'http://www.hl7korea.or.kr/fhir/krcore/StructureDefinition/krcore-medicationIngredient'
const ATC = 'http://www.whocc.no/atc'
const EDI = 'http://www.hl7korea.or.kr/CodeSystem/hira-edi-medication'
const SNOMED = 'http://snomed.info/sct'
const ABSENT = 'http://terminology.hl7.org/CodeSystem/data-absent-reason'

// 성분명 사전에 있는 ATC(리피토)와 없는 ATC(네비보롤)
const ATC_IN_DICT = 'C10AA05'
const ATC_NOT_IN_DICT = 'C07AB12'
const PRODUCT_IN_DICT = '리피토정10밀리그램'

type Json = Record<string, unknown>

const atcIngredient = (code: string): Json => ({
  url: INGREDIENT_URL,
  valueCodeableConcept: { coding: [{ system: ATC, code, display: 'x' }] },
})

const ingredientExt = (system: string, code: string): Json => ({
  url: INGREDIENT_URL,
  valueCodeableConcept: { coding: [{ system, code }] },
})

/** 공식 예시 02 모양의 MedicationRequest(필요한 필드만 덮어쓴다) */
function exampleRequest(overrides: Json = {}): Json {
  return {
    resourceType: 'MedicationRequest',
    id: 'mr-02',
    status: 'active',
    intent: 'order',
    subject: { reference: 'Patient/p1', display: '홍길동' },
    medicationCodeableConcept: {
      extension: [atcIngredient(ATC_NOT_IN_DICT)],
      coding: [
        {
          system: EDI,
          code: '641806960',
          display: '네비레트엠정2.5밀리그램(네비보롤염산염)_(2.725mg/1정)',
        },
      ],
    },
    dosageInstruction: [
      {
        text: '30일간 아침과 저녁에 각각 1정 복용',
        timing: { repeat: { frequency: 2, period: 1, periodUnit: 'd', when: ['MORN', 'EVE'] } },
        doseAndRate: [
          {
            doseQuantity: {
              value: 1,
              unit: '알',
              system: 'http://unitsofmeasure.org',
              code: '{tbl}',
            },
          },
        ],
      },
    ],
    dispenseRequest: {
      expectedSupplyDuration: {
        value: 30,
        unit: '일',
        system: 'http://unitsofmeasure.org',
        code: 'd',
      },
    },
    ...overrides,
  }
}

function bundle(...resources: Json[]): Json {
  return {
    resourceType: 'Bundle',
    type: 'collection',
    entry: resources.map((resource) => ({ resource })),
  }
}

/** 성공 결과를 꺼낸다. 실패면 테스트를 깨뜨린다 */
function parsed(input: unknown) {
  const result = parseKrCore(input)
  if (!result.ok) throw new Error(`expected ok, got ${result.reason}`)
  return result
}

function onlyMed(input: unknown): Medication {
  const { meds } = parsed(input)
  expect(meds).toHaveLength(1)
  return meds[0] as Medication
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

describe('parseKrCore — 입력 계약과 전체 거절(T4.1)', () => {
  it.each([
    ['JSON 아닌 문자열', 'not json {'],
    ['숫자', 42],
    ['null', null],
    ['배열', []],
    ['JSON 문자열이지만 객체 아님', '123'],
  ])('%s → notJson', (_name, input) => {
    expect(parseKrCore(input)).toEqual({ ok: false, reason: 'notJson' })
  })

  it.each([
    ['Patient 단독', { resourceType: 'Patient', id: 'p1' }],
    ['빈 Bundle', { resourceType: 'Bundle', type: 'collection', entry: [] }],
    ['entry 없는 Bundle', { resourceType: 'Bundle', type: 'collection' }],
    ['entry가 배열 아닌 Bundle', { resourceType: 'Bundle', entry: 'x' }],
    ['Medication만 든 Bundle', bundle({ resourceType: 'Medication', id: 'm1' })],
  ])('%s → noMedicationRequest', (_name, input) => {
    expect(parseKrCore(input)).toEqual({ ok: false, reason: 'noMedicationRequest' })
  })

  it('문자열 JSON 입력도 받는다', () => {
    const med = onlyMed(JSON.stringify(exampleRequest()))
    expect(med.productName).toBe('네비레트엠정2.5밀리그램(네비보롤염산염)_(2.725mg/1정)')
  })

  it('Bundle의 객체 아닌 entry·resourceType이 틀린 리소스는 건너뛴다', () => {
    const input = {
      resourceType: 'Bundle',
      entry: [null, 'x', { resource: { resourceType: 5 } }, { resource: exampleRequest() }],
    }
    const result = parsed(input)
    expect(result.meds).toHaveLength(1)
    expect(result.errors).toEqual([])
  })

  it('최상위 MedicationRequest 하나와 Bundle을 모두 받는다', () => {
    expect(parsed(exampleRequest()).meds).toHaveLength(1)
    expect(parsed(bundle(exampleRequest(), exampleRequest())).meds).toHaveLength(2)
  })
})

describe('parseKrCore — 참조 해석과 제품명 순서(T4.2)', () => {
  const medication = (id: string, code: Json): Json => ({ resourceType: 'Medication', id, code })
  const byReference = (reference: string, extra: Json = {}): Json => {
    const { medicationCodeableConcept: _omit, ...rest } = exampleRequest(extra)
    return { ...rest, medicationReference: { reference } }
  }

  it('#id → 그 MedicationRequest의 contained에서 찾는다', () => {
    const request = byReference('#med1', {
      contained: [medication('med1', { text: '컨테인드약' })],
    })
    expect(onlyMed(request).productName).toBe('컨테인드약')
  })

  it('Medication/<id> → Bundle 항목의 resourceType/id로 찾는다', () => {
    const input = bundle(
      medication('other', { text: '다른약' }),
      medication('m1', { text: '번들약' }),
      byReference('Medication/m1'),
    )
    expect(onlyMed(input).productName).toBe('번들약')
  })

  it('절대 URL → entry.fullUrl로 찾는다', () => {
    const input = {
      resourceType: 'Bundle',
      entry: [
        {
          fullUrl: 'urn:uuid:1111',
          resource: medication('x', { text: 'URL약' }),
        },
        { resource: byReference('urn:uuid:1111') },
      ],
    }
    expect(onlyMed(input).productName).toBe('URL약')
  })

  it.each([
    ['파일 밖 Medication/<id>', 'Medication/missing'],
    ['contained에 없는 #id', '#none'],
    ['파일 밖 절대 URL', 'https://example.org/fhir/Medication/9'],
  ])('%s → productName: "" 행을 남긴다', (_name, reference) => {
    const med = onlyMed(bundle(byReference(reference)))
    expect(med.productName).toBe('')
    expect(med.dose).toBe(1)
  })

  it('참조 대상이 Medication이 아니면 찾지 못한 것으로 본다', () => {
    const request = byReference('#p', {
      contained: [{ resourceType: 'Patient', id: 'p', code: { text: '환자' } }],
    })
    expect(onlyMed(request).productName).toBe('')
  })

  it('1단계: medicationCodeableConcept.text가 가장 먼저다', () => {
    const request = exampleRequest({
      medicationCodeableConcept: {
        text: '텍스트이름',
        coding: [{ system: EDI, code: '1', display: '디스플레이이름' }],
      },
    })
    expect(onlyMed(request).productName).toBe('텍스트이름')
  })

  it('2단계: text가 없으면 coding[].display 중 처음 있는 것', () => {
    const request = exampleRequest({
      medicationCodeableConcept: {
        coding: [{ system: EDI, code: '1' }, { display: '두번째디스플레이' }],
      },
    })
    expect(onlyMed(request).productName).toBe('두번째디스플레이')
  })

  it('3단계: 참조한 Medication.code.text', () => {
    const request = byReference('#m', {
      contained: [medication('m', { text: '코드텍스트', coding: [{ display: '코드디스플레이' }] })],
    })
    expect(onlyMed(request).productName).toBe('코드텍스트')
  })

  it('4단계: 참조한 Medication.code.coding[].display', () => {
    const request = byReference('#m', {
      contained: [
        medication('m', { coding: [{ system: EDI, code: '9', display: '코드디스플레이' }] }),
      ],
    })
    expect(onlyMed(request).productName).toBe('코드디스플레이')
  })

  it('이름 없이 HIRA EDI 코드만 있으면 "EDI <코드>"', () => {
    const direct = exampleRequest({
      medicationCodeableConcept: { coding: [{ system: EDI, code: '641806960' }] },
    })
    expect(onlyMed(direct).productName).toBe('EDI 641806960')

    const referenced = byReference('#m', {
      contained: [medication('m', { coding: [{ system: EDI, code: '12345' }] })],
    })
    expect(onlyMed(referenced).productName).toBe('EDI 12345')
  })

  it('이름도 EDI 코드도 없으면 productName: ""', () => {
    const request = exampleRequest({
      medicationCodeableConcept: { coding: [{ system: SNOMED, code: '1' }] },
    })
    expect(onlyMed(request).productName).toBe('')
  })
})

describe('parseKrCore — 성분 위치와 ATC 규칙(T4.3)', () => {
  const withMcc = (extension: Json[] | undefined, extra: Json = {}): Json =>
    exampleRequest({
      medicationCodeableConcept: {
        text: '아무약',
        ...(extension === undefined ? {} : { extension }),
      },
      ...extra,
    })

  it('ATC 1개이고 사전에 있으면 ingredientCode를 넣는다', () => {
    expect(onlyMed(withMcc([atcIngredient(ATC_IN_DICT)])).ingredientCode).toBe(ATC_IN_DICT)
  })

  it('SNOMED 코딩만 있으면 넣지 않는다', () => {
    expect(onlyMed(withMcc([ingredientExt(SNOMED, '387517004')])).ingredientCode).toBeUndefined()
  })

  it('data-absent-reason이면 넣지 않는다(공식 예시 04)', () => {
    expect(onlyMed(withMcc([ingredientExt(ABSENT, 'unknown')])).ingredientCode).toBeUndefined()
  })

  it('ATC가 사전에 없으면 넣지 않는다', () => {
    expect(onlyMed(withMcc([atcIngredient(ATC_NOT_IN_DICT)])).ingredientCode).toBeUndefined()
  })

  it('성분이 2개 이상(복합제)이면 넣지 않는다', () => {
    const request = withMcc([atcIngredient(ATC_IN_DICT), atcIngredient('C09CA01')])
    expect(onlyMed(request).ingredientCode).toBeUndefined()
  })

  it('사전에 있는 제품명이지만 ATC가 다르면 넣지 않는다(G10)', () => {
    const request = exampleRequest({
      medicationCodeableConcept: {
        text: PRODUCT_IN_DICT,
        extension: [atcIngredient(ATC_NOT_IN_DICT)],
      },
    })
    const med = onlyMed(request)
    expect(med.productName).toBe(PRODUCT_IN_DICT)
    expect(med.ingredientCode).toBeUndefined()
  })

  it('성분이 없으면 제품명으로 사전에 있어도 넣지 않는다', () => {
    const request = exampleRequest({ medicationCodeableConcept: { text: PRODUCT_IN_DICT } })
    expect(onlyMed(request).ingredientCode).toBeUndefined()
  })

  it('위치 1: medicationCodeableConcept.extension이 MedicationRequest.extension보다 먼저다', () => {
    const request = withMcc([atcIngredient(ATC_NOT_IN_DICT)], {
      extension: [atcIngredient(ATC_IN_DICT)],
    })
    expect(onlyMed(request).ingredientCode).toBeUndefined()
  })

  it('위치 2: 위치 1에 성분이 없으면 MedicationRequest.extension', () => {
    const request = withMcc(undefined, {
      extension: [{ url: 'http://other', valueString: 'x' }, atcIngredient(ATC_IN_DICT)],
    })
    expect(onlyMed(request).ingredientCode).toBe(ATC_IN_DICT)
  })

  it('다른 URL의 확장은 성분 항목이 아니다', () => {
    const request = withMcc([{ url: 'http://other', valueCodeableConcept: { coding: [] } }], {
      extension: [atcIngredient(ATC_IN_DICT)],
    })
    expect(onlyMed(request).ingredientCode).toBe(ATC_IN_DICT)
  })

  const referencedMedication = (ingredient: Json[], extra: Json = {}): Json => {
    const { medicationCodeableConcept: _omit, ...rest } = exampleRequest(extra)
    return {
      ...rest,
      medicationReference: { reference: '#m' },
      contained: [{ resourceType: 'Medication', id: 'm', code: { text: '참조약' }, ingredient }],
    }
  }

  it('위치 3: 확장이 없으면 참조한 Medication.ingredient[].itemCodeableConcept', () => {
    const request = referencedMedication([
      { itemCodeableConcept: { coding: [{ system: ATC, code: ATC_IN_DICT }] } },
    ])
    expect(onlyMed(request).ingredientCode).toBe(ATC_IN_DICT)
  })

  it('위치 2가 위치 3보다 먼저다', () => {
    const request = referencedMedication(
      [{ itemCodeableConcept: { coding: [{ system: ATC, code: ATC_IN_DICT }] } }],
      { extension: [ingredientExt(SNOMED, '1')] },
    )
    expect(onlyMed(request).ingredientCode).toBeUndefined()
  })

  it('위치 3에서도 성분 2개 이상이면 넣지 않는다', () => {
    const item = { itemCodeableConcept: { coding: [{ system: ATC, code: ATC_IN_DICT }] } }
    expect(onlyMed(referencedMedication([item, item])).ingredientCode).toBeUndefined()
  })
})

describe('parseKrCore — 용법 매핑(T4.4)', () => {
  it('공식 예시 02를 약 표 행으로 바꾼다', () => {
    expect(onlyMed(exampleRequest())).toEqual({
      productName: '네비레트엠정2.5밀리그램(네비보롤염산염)_(2.725mg/1정)',
      dose: 1,
      unitCode: 'TAB',
      frequency: 2,
      slots: [{ slot: 'morning' }, { slot: 'evening' }],
      days: 30,
      irregular: false,
      slotsDefaulted: false,
      confirmed: false,
      manualFields: [],
      source: 'krcore',
      sourceText: '30일간 아침과 저녁에 각각 1정 복용',
    })
  })

  const dosage = (d: Json, extra: Json = {}): Json =>
    exampleRequest({ dosageInstruction: [d], ...extra })

  it('when이 끼니 미지정이면 기본 칸 + slotsDefaulted: true', () => {
    const med = onlyMed(
      dosage({ timing: { repeat: { frequency: 3, period: 1, periodUnit: 'd', when: ['PC'] } } }),
    )
    expect(med.slots).toEqual([
      { slot: 'morning', mealCode: 'AFTER_MEAL' },
      { slot: 'noon', mealCode: 'AFTER_MEAL' },
      { slot: 'evening', mealCode: 'AFTER_MEAL' },
    ])
    expect(med.slotsDefaulted).toBe(true)
    expect(med.frequency).toBe(3)
  })

  it('timeOfDay가 있으면 특정 칸 값이어도 기본 칸', () => {
    const med = onlyMed(
      dosage({
        timing: {
          repeat: {
            frequency: 1,
            period: 1,
            periodUnit: 'd',
            when: ['HS'],
            timeOfDay: ['21:00:00'],
          },
        },
      }),
    )
    expect(med.slots).toEqual([{ slot: 'morning' }])
    expect(med.slotsDefaulted).toBe(true)
  })

  it('period가 없고 periodUnit d면 하루 횟수', () => {
    const med = onlyMed(dosage({ timing: { repeat: { frequency: 1, periodUnit: 'd' } } }))
    expect(med.frequency).toBe(1)
    expect(med.irregular).toBe(false)
  })

  it('periodUnit이 없으면 frequency를 비우고 자유 용법이 아니다', () => {
    const med = onlyMed(dosage({ timing: { repeat: { frequency: 2 } } }))
    expect(med.frequency).toBeUndefined()
    expect(med.irregular).toBe(false)
    expect(med.slots).toEqual([])
    expect(med.slotsDefaulted).toBe(false)
  })

  it('dosageInstruction이 없으면 용법 필드가 비고 slotsDefaulted는 false', () => {
    const { dosageInstruction: _omit, ...rest } = exampleRequest()
    const med = onlyMed(rest)
    expect(med).toMatchObject({ slots: [], slotsDefaulted: false, irregular: false })
    expect(med.dose).toBeUndefined()
    expect(med.frequency).toBeUndefined()
    expect(med.sourceText).toBeUndefined()
    expect(med.freeText).toBeUndefined()
  })

  it('주 단위 주기면 irregular, frequency 비움, 칸 비움, 원문이 freeText', () => {
    const med = onlyMed(
      dosage({
        text: '일주일에 한 번 복용',
        timing: { repeat: { frequency: 1, period: 1, periodUnit: 'wk', when: ['MORN'] } },
        doseAndRate: [{ doseQuantity: { value: 1, code: '{tbl}' } }],
      }),
    )
    expect(med).toMatchObject({
      irregular: true,
      slots: [],
      slotsDefaulted: false,
      freeText: '일주일에 한 번 복용',
      dose: 1,
      unitCode: 'TAB',
    })
    expect(med.frequency).toBeUndefined()
  })

  it('asNeeded 없이 원문에만 «필요시»가 있으면 irregular, 칸 비움, 원문이 freeText(H3)', () => {
    const med = onlyMed(
      dosage({
        text: '통증 시 필요시 1정',
        timing: { repeat: { frequency: 3, period: 1, periodUnit: 'd', when: ['PCM'] } },
        doseAndRate: [{ doseQuantity: { value: 1, code: '{tbl}' } }],
      }),
    )
    expect(med.irregular).toBe(true)
    expect(med.slots).toEqual([])
    expect(med.slotsDefaulted).toBe(false)
    expect(med.freeText).toBe('통증 시 필요시 1정')
  })

  it('둘째 dosageInstruction 원문에만 «필요시»가 있어도 irregular(H3, 이은 원문으로 판정)', () => {
    const med = onlyMed(
      exampleRequest({
        dosageInstruction: [
          {
            text: '1일 3회 식후',
            timing: { repeat: { frequency: 3, period: 1, periodUnit: 'd', when: ['PCM'] } },
            doseAndRate: [{ doseQuantity: { value: 1, code: '{tbl}' } }],
          },
          { text: '통증 심하면 필요시 1정 추가' },
        ],
      }),
    )
    expect(med.irregular).toBe(true)
    expect(med.slots).toEqual([])
    expect(med.slotsDefaulted).toBe(false)
    expect(med.freeText).toBe('1일 3회 식후\n통증 심하면 필요시 1정 추가')
  })

  it('period > 1 하루 단위면 irregular, 원문이 없으면 주기 문장', () => {
    const med = onlyMed(
      dosage({ timing: { repeat: { frequency: 1, period: 2, periodUnit: 'd' } } }),
    )
    expect(med.irregular).toBe(true)
    expect(med.frequency).toBeUndefined()
    expect(med.freeText).toBe('2일마다 1회')
  })

  it('doseRange면 dose 비움, irregular, 범위 문장 freeText', () => {
    const med = onlyMed(
      dosage({
        timing: { repeat: { frequency: 3, period: 1, periodUnit: 'd', when: ['PCM'] } },
        doseAndRate: [
          { doseRange: { low: { value: 1, code: '{tbl}' }, high: { value: 2, code: '{tbl}' } } },
        ],
      }),
    )
    expect(med.dose).toBeUndefined()
    expect(med.irregular).toBe(true)
    expect(med.slots).toEqual([])
    expect(med.slotsDefaulted).toBe(false)
    // G7: 주기 문장도 만들 수 있으면 «, »로 잇는다
    expect(med.freeText).toBe('1회 1~2정, 1일 3회')
    expect(med.frequency).toBe(3)
  })

  it('doseRange만 있으면 범위 문장만 freeText', () => {
    const range = { low: { value: 1, unit: '포' }, high: { value: 2, unit: '포' } }
    const med = onlyMed(dosage({ doseAndRate: [{ doseRange: range }] }))
    expect(med.freeText).toBe('1회 1~2포')
    expect(med.unitCode).toBeUndefined()
  })

  it('정규 처방에는 freeText를 넣지 않는다', () => {
    expect(onlyMed(exampleRequest()).freeText).toBeUndefined()
  })

  it('필요시만 있고 원문이 없으면 freeText를 비운다', () => {
    const med = onlyMed(dosage({ asNeededBoolean: true }))
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBeUndefined()
  })

  it.each([
    ['asNeededBoolean', { asNeededBoolean: true }],
    ['asNeededCodeableConcept', { asNeededCodeableConcept: { text: '통증' } }],
  ])('%s + 하루 주기 + 원문 없음 → 주기 문장을 만들지 않고 freeText를 비운다', (_name, prn) => {
    const med = onlyMed(
      dosage({
        ...prn,
        timing: { repeat: { frequency: 3, period: 1, periodUnit: 'd' } },
        doseAndRate: [
          { doseRange: { low: { value: 1, code: '{tbl}' }, high: { value: 2, code: '{tbl}' } } },
        ],
      }),
    )
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBeUndefined()
  })

  it('필요시라도 원문이 있으면 원문이 freeText', () => {
    const med = onlyMed(dosage({ asNeededBoolean: true, text: '아플 때 1정' }))
    expect(med.freeText).toBe('아플 때 1정')
  })

  it('asNeededCodeableConcept만 있어도 irregular(칸 비움)', () => {
    const med = onlyMed(
      dosage({
        asNeededCodeableConcept: { text: '통증' },
        timing: { repeat: { when: ['MORN'] } },
      }),
    )
    expect(med).toMatchObject({ irregular: true, slots: [], slotsDefaulted: false })
  })

  it('doseRange 행은 unitCode를 비우고 단위는 freeText에만 나온다', () => {
    const range = { low: { value: 1, code: '{tbl}' }, high: { value: 2, code: '{tbl}' } }
    const med = onlyMed(dosage({ doseAndRate: [{ doseRange: range }] }))
    expect(med.unitCode).toBeUndefined()
    expect(med.dose).toBeUndefined()
    expect(med.freeText).toBe('1회 1~2정')
  })

  it('periodUnit d이고 period < 1이면 irregular가 아니고 frequency를 비운다', () => {
    const med = onlyMed(
      dosage({ timing: { repeat: { frequency: 2, period: 0.5, periodUnit: 'd' } } }),
    )
    expect(med.irregular).toBe(false)
    expect(med.frequency).toBeUndefined()
  })

  it.each([
    ['0', 0],
    ['음수', -1],
  ])('1회량이 %s이면 dose를 비운다', (_name, value) => {
    const med = onlyMed(dosage({ doseAndRate: [{ doseQuantity: { value, code: '{tbl}' } }] }))
    expect(med.dose).toBeUndefined()
    expect(med.unitCode).toBe('TAB')
  })

  it('언어 파일에 없는 단위(mg)는 unitCode를 비운다', () => {
    const med = onlyMed(dosage({ doseAndRate: [{ doseQuantity: { value: 5, code: 'mg' } }] }))
    expect(med.dose).toBe(5)
    expect(med.unitCode).toBeUndefined()
  })

  it.each([
    ['code d', { value: 7, code: 'd' }, 7],
    ['code 없고 unit d', { value: 7, unit: 'd' }, 7],
    ['빈 code는 없는 것으로 보고 unit d', { value: 7, unit: 'd', code: '' }, 7],
    ['공백 code는 없는 것으로 보고 unit d', { value: 7, unit: 'd', code: '  ' }, 7],
    ['code wk', { value: 2, code: 'wk', unit: 'd' }, undefined],
    ['정수 아님', { value: 2.5, code: 'd' }, undefined],
    ['0', { value: 0, code: 'd' }, undefined],
  ])('일수: %s', (_name, duration, expected) => {
    const med = onlyMed(exampleRequest({ dispenseRequest: { expectedSupplyDuration: duration } }))
    expect(med.days).toBe(expected)
  })

  it('dosageInstruction이 여러 개면 첫 항목으로 값을 만들고 text는 줄로 잇는다(G5)', () => {
    const med = onlyMed(
      exampleRequest({
        dosageInstruction: [
          {
            text: '필요시 1정',
            asNeededBoolean: true,
            doseAndRate: [{ doseQuantity: { value: 1, code: '{tbl}' } }],
          },
          { text: '하루 최대 3정', doseAndRate: [{ doseQuantity: { value: 9, code: '{cap}' } }] },
        ],
      }),
    )
    expect(med.dose).toBe(1)
    expect(med.unitCode).toBe('TAB')
    expect(med.freeText).toBe('필요시 1정\n하루 최대 3정')
    expect(med.sourceText).toBe('필요시 1정\n하루 최대 3정')
  })
})

describe('parseKrCore — sourceText(G11)', () => {
  it('결과 sourceText는 모든 MedicationRequest의 text를 문서 순서로 줄로 잇는다', () => {
    const second = exampleRequest({
      dosageInstruction: [{ text: '둘째 1' }, { text: '둘째 2' }],
    })
    const third = exampleRequest({ dosageInstruction: [{ doseAndRate: [] }] })
    const result = parsed(bundle(exampleRequest(), second, third))
    expect(result.sourceText).toBe('30일간 아침과 저녁에 각각 1정 복용\n둘째 1\n둘째 2')
    expect(result.meds[1]?.sourceText).toBe('둘째 1\n둘째 2')
    expect(result.meds[2]?.sourceText).toBeUndefined()
  })
})

describe('parseKrCore — 부분 실패와 행 계약(T4.4)', () => {
  it('dosageInstruction 타입이 틀린 항목은 invalidStructure, 나머지 행은 남는다', () => {
    const broken = exampleRequest({ dosageInstruction: { text: '배열 아님' } })
    const result = parsed(bundle(exampleRequest(), { resourceType: 'Patient' }, broken))
    expect(result.meds).toHaveLength(1)
    expect(result.errors).toEqual([{ index: 1, reason: 'invalidStructure' }])
  })

  it('다른 필드 타입 오류도 invalidStructure', () => {
    const broken = exampleRequest({ medicationCodeableConcept: { text: 3 } })
    const result = parsed(bundle(broken, exampleRequest()))
    expect(result.errors).toEqual([{ index: 0, reason: 'invalidStructure' }])
    expect(result.meds).toHaveLength(1)
  })

  it.each([
    ['0', 0],
    ['소수', 2.5],
    ['음수', -1],
  ])('하루 횟수가 %s이면 frequency를 비우고 행을 남긴다(G2)', (_name, frequency) => {
    const odd = exampleRequest({
      dosageInstruction: [{ timing: { repeat: { frequency, period: 1, periodUnit: 'd' } } }],
    })
    const result = parsed(bundle(exampleRequest(), odd))
    expect(result.errors).toEqual([])
    expect(result.meds).toHaveLength(2)
    expect(result.meds[1]?.frequency).toBeUndefined()
    expect(result.meds[1]).toMatchObject({ slots: [], slotsDefaulted: false })
  })

  it('fullUrl이 문자열이 아니어도 그 entry의 리소스는 남기고 인덱스가 밀리지 않는다', () => {
    const input = {
      resourceType: 'Bundle',
      entry: [
        { fullUrl: 1, resource: exampleRequest() },
        { resource: exampleRequest({ dosageInstruction: 'x' }) },
      ],
    }
    const result = parsed(input)
    expect(result.meds).toHaveLength(1)
    expect(result.errors).toEqual([{ index: 1, reason: 'invalidStructure' }])
  })

  it('invalidStructure 항목의 text도 결과 sourceText에 남는다(G11)', () => {
    const broken = exampleRequest({
      dosageInstruction: [{ text: '원문', timing: { repeat: { when: 'MORN' } } }, { text: 5 }],
    })
    const result = parsed(broken)
    expect(result.errors).toEqual([{ index: 0, reason: 'invalidStructure' }])
    expect(result.sourceText).toBe('원문')
  })

  it('모든 항목이 실패해도 ok: true에 빈 meds와 errors', () => {
    const result = parsed(exampleRequest({ dosageInstruction: 'x' }))
    expect(result.meds).toEqual([])
    expect(result.errors).toEqual([{ index: 0, reason: 'invalidStructure' }])
  })

  it('돌려주는 모든 행이 MedicationSchema.parse를 통과하고 고정 필드를 가진다', () => {
    const input = bundle(
      exampleRequest(),
      exampleRequest({ dosageInstruction: [{ asNeededBoolean: true, text: '필요시' }] }),
      exampleRequest({ medicationCodeableConcept: { coding: [{ system: EDI, code: '1' }] } }),
      exampleRequest({ dosageInstruction: [] }),
    )
    const { meds } = parsed(input)
    expect(meds).toHaveLength(4)
    for (const med of meds) {
      expect(() => MedicationSchema.parse(med)).not.toThrow()
      expect(med).toMatchObject({ confirmed: false, manualFields: [], source: 'krcore' })
      expect(typeof med.slotsDefaulted).toBe('boolean')
    }
  })

  it('Patient·subject 이름이 결과 어디에도 없다', () => {
    const patient = {
      resourceType: 'Patient',
      id: 'p1',
      name: [{ text: '김비밀환자' }],
      identifier: [{ value: 'ID-998877' }],
    }
    const request = exampleRequest({ subject: { reference: 'Patient/p1', display: '김비밀환자' } })
    const text = JSON.stringify(parseKrCore(bundle(patient, request)))
    expect(text).not.toContain('김비밀환자')
    expect(text).not.toContain('ID-998877')
  })

  it('동결한 입력을 바꾸지 않는다', () => {
    const input = deepFreeze(
      bundle(
        exampleRequest({
          medicationCodeableConcept: { extension: [atcIngredient(ATC_IN_DICT)], text: '약' },
        }),
        exampleRequest({ dosageInstruction: [{ asNeededBoolean: true }] }),
      ),
    )
    const snapshot = JSON.stringify(input)
    expect(() => parseKrCore(input)).not.toThrow()
    expect(JSON.stringify(input)).toBe(snapshot)
  })
})
