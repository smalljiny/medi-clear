import { describe, expect, it } from 'vitest'
import { BookletInputSchema, type Medication } from '../../domain/index.ts'
import type { DraftForm, RxState } from '../state.ts'
import { strings } from '../strings.ko.ts'
import { analyzeDraft, fieldErrors, toBookletInput, validateDraft } from './draft.ts'

// 모든 칸이 올바른 기본 폼. 테스트마다 필요한 칸만 바꾼다
function makeDraft(patch: Partial<DraftForm> = {}): DraftForm {
  return {
    memo: '수술 부위를 깨끗하게 유지하세요',
    lang: 'en',
    checkedCodes: ['NO_ALCOHOL'],
    dischargeDate: '2026-03-02',
    patientName: '',
    nextVisitDate: '',
    nextVisitTime: '',
    nextVisitDept: '',
    allergies: '',
    procedures: '',
    wardPhone: '02-1234-5678',
    ...patch,
  }
}

const med: Medication = {
  productName: '타이레놀정500mg',
  dose: 1,
  frequency: 3,
  slots: [{ slot: 'morning' }, { slot: 'noon' }, { slot: 'evening' }],
  days: 3,
  irregular: false,
  confirmed: false,
  manualFields: [],
  source: 'krcore',
}

function makeRx(meds: readonly Medication[]): RxState {
  return { source: 'krcore', meds, errors: [], sourceText: '', removedCount: 0 }
}

describe('validateDraft', () => {
  it('올바른 폼이면 막는 이유와 경고가 없다', () => {
    expect(validateDraft(makeDraft())).toEqual({ blockers: [], warnings: [] })
  })

  it('메모가 공백뿐이면 "교육 메모를 입력해 주세요"로 막는다', () => {
    const { blockers } = validateDraft(makeDraft({ memo: '  \n ' }))
    expect(blockers).toContain('교육 메모를 입력해 주세요')
  })

  it('메모가 빈 문자열이어도 막는다', () => {
    expect(validateDraft(makeDraft({ memo: '' })).blockers).toContain(strings.draft.memoEmpty)
  })

  it.each(['', 'ko', 'EN', 'fr'])('언어가 %j이면 언어 선택을 요구한다', (lang) => {
    expect(validateDraft(makeDraft({ lang })).blockers).toContain(strings.draft.langMissing)
  })

  it.each(['zh', 'vi', 'th'])('언어 %s는 통과한다', (lang) => {
    expect(validateDraft(makeDraft({ lang })).blockers).toEqual([])
  })

  it('퇴원일이 비었으면 퇴원일 오류로 막는다', () => {
    expect(validateDraft(makeDraft({ dischargeDate: '' })).blockers).toContain(
      strings.draft.dischargeDateInvalid,
    )
  })

  it.each(['2026-02-30', '2026-13-01', '2026/03/02', '20260302'])(
    '퇴원일 %s는 실재하지 않거나 형식이 틀려 막는다',
    (dischargeDate) => {
      expect(validateDraft(makeDraft({ dischargeDate })).blockers).toContain(
        strings.draft.dischargeDateInvalid,
      )
    },
  )

  it('퇴원일 2028-02-29(윤년)는 통과한다', () => {
    expect(validateDraft(makeDraft({ dischargeDate: '2028-02-29' })).blockers).toEqual([])
  })

  it('다음 진료 날짜 없이 시간만 있으면 막는다(P-1)', () => {
    const { blockers } = validateDraft(makeDraft({ nextVisitDate: '', nextVisitTime: '10:00' }))
    expect(blockers).toContain('다음 진료 날짜를 넣거나 시간·과를 지워 주세요')
  })

  it('다음 진료 날짜 없이 과만 있어도 같다', () => {
    const { blockers } = validateDraft(makeDraft({ nextVisitDate: '', nextVisitDept: 'GS' }))
    expect(blockers).toContain('다음 진료 날짜를 넣거나 시간·과를 지워 주세요')
  })

  it('다음 진료 세 칸이 모두 비면 막지 않는다', () => {
    expect(validateDraft(makeDraft()).blockers).toEqual([])
  })

  it.each(['2026-02-30', '2026-3-9'])('다음 진료 날짜 %s는 형식 오류로 막는다', (nextVisitDate) => {
    expect(validateDraft(makeDraft({ nextVisitDate })).blockers).toContain(
      strings.draft.nextVisitDateInvalid,
    )
  })

  it.each(['25:00', '10:00:00', '9:00', '10시'])(
    '다음 진료 시간 %s는 형식 오류로 막는다',
    (nextVisitTime) => {
      const { blockers } = validateDraft(makeDraft({ nextVisitDate: '2026-03-10', nextVisitTime }))
      expect(blockers).toContain(strings.draft.nextVisitTimeInvalid)
    },
  )

  it('날짜 없이 형식이 틀린 시간이 있으면 두 이유를 모두 보인다', () => {
    const { blockers } = validateDraft(makeDraft({ nextVisitTime: '25:00' }))
    expect(blockers).toEqual([
      strings.draft.nextVisitDateRequired,
      strings.draft.nextVisitTimeInvalid,
    ])
  })

  it('다음 진료 날짜·시간·과가 올바르면 통과한다', () => {
    const draft = makeDraft({
      nextVisitDate: '2026-03-10',
      nextVisitTime: '09:30',
      nextVisitDept: 'GS',
    })
    expect(validateDraft(draft).blockers).toEqual([])
  })

  it('병동 전화가 비면 막지 않고 경고만 한다', () => {
    expect(validateDraft(makeDraft({ wardPhone: '' }))).toEqual({
      blockers: [],
      warnings: ['병동 전화가 없으면 인쇄·QR이 잠깁니다'],
    })
  })

  it('병동 전화가 공백뿐이면 빈 칸으로 보고 경고한다', () => {
    expect(validateDraft(makeDraft({ wardPhone: '   ' })).warnings).toEqual([
      strings.draft.wardPhoneMissing,
    ])
  })

  it.each(['02-123', '02-1234-5678-9', '02 1234 5678', '전화번호'])(
    '병동 전화 %j는 형식 오류로 막는다',
    (wardPhone) => {
      const result = validateDraft(makeDraft({ wardPhone }))
      expect(result.blockers).toContain(strings.draft.wardPhoneInvalid)
      expect(result.warnings).toEqual([])
    },
  )

  it("병동 전화 '02-1234-5678'은 오류·경고가 없다", () => {
    expect(validateDraft(makeDraft({ wardPhone: '02-1234-5678' }))).toEqual({
      blockers: [],
      warnings: [],
    })
  })

  it('9자·13자 경계값은 통과한다', () => {
    expect(validateDraft(makeDraft({ wardPhone: '021234567' })).blockers).toEqual([])
    expect(validateDraft(makeDraft({ wardPhone: '0212-3456-789' })).blockers).toEqual([])
  })

  it('여러 오류를 정해진 순서로 모두 돌려준다', () => {
    const draft = makeDraft({ memo: ' ', lang: '', dischargeDate: '', wardPhone: '1' })
    expect(validateDraft(draft).blockers).toEqual([
      strings.draft.memoEmpty,
      strings.draft.langMissing,
      strings.draft.dischargeDateInvalid,
      strings.draft.wardPhoneInvalid,
    ])
  })
})

describe('toBookletInput', () => {
  it('막는 이유가 있으면 ok: false와 그 이유를 돌려준다', () => {
    const result = toBookletInput(makeDraft({ memo: '' }), null)
    expect(result).toEqual({ ok: false, blockers: [strings.draft.memoEmpty] })
  })

  it('다음 진료 세 칸이 모두 비면 nextVisit 키가 없다', () => {
    const result = toBookletInput(makeDraft(), null)
    if (!result.ok) throw new Error('ok여야 한다')
    expect('nextVisit' in result.input).toBe(false)
  })

  it('빈 선택 칸은 키를 넣지 않고 meds는 처방이 없으면 빈 배열이다', () => {
    const result = toBookletInput(
      makeDraft({ patientName: '  ', allergies: '', procedures: ' ' }),
      null,
    )
    expect(result).toEqual({
      ok: true,
      input: {
        lang: 'en',
        memo: '수술 부위를 깨끗하게 유지하세요',
        wardPhone: '02-1234-5678',
        dischargeDate: '2026-03-02',
        checkedCodes: ['NO_ALCOHOL'],
        meds: [],
      },
    })
  })

  it('날짜만 있으면 nextVisit은 { date }만 담는다', () => {
    const result = toBookletInput(makeDraft({ nextVisitDate: '2026-03-10' }), null)
    if (!result.ok) throw new Error('ok여야 한다')
    expect(result.input.nextVisit).toEqual({ date: '2026-03-10' })
  })

  it('선택 칸이 채워지면 모두 담고 처방 약을 복사한다', () => {
    const rx = makeRx([med])
    const draft = makeDraft({
      patientName: '홍길동',
      nextVisitDate: '2026-03-10',
      nextVisitTime: '09:30',
      nextVisitDept: 'GS',
      allergies: '페니실린',
      procedures: '복강경 담낭절제술',
    })
    const result = toBookletInput(draft, rx)
    if (!result.ok) throw new Error('ok여야 한다')
    expect(result.input).toMatchObject({
      patientName: '홍길동',
      nextVisit: { date: '2026-03-10', time: '09:30', deptCode: 'GS' },
      allergies: '페니실린',
      procedures: '복강경 담낭절제술',
      meds: [med],
    })
    // 입력 배열과 다른 새 배열이다(불변)
    expect(result.input.meds).not.toBe(rx.meds)
    expect(result.input.checkedCodes).not.toBe(draft.checkedCodes)
  })

  it('성공한 결과는 BookletInputSchema.safeParse를 통과한다', () => {
    const draft = makeDraft({
      nextVisitDate: '2026-03-10',
      nextVisitTime: '14:00',
      patientName: '김',
    })
    const result = toBookletInput(draft, makeRx([med]))
    if (!result.ok) throw new Error('ok여야 한다')
    expect(BookletInputSchema.safeParse(result.input).success).toBe(true)
  })

  it('스키마 검증에 실패하면 일반 오류로 막는다', () => {
    // validateDraft는 약 행을 보지 않으므로 스키마에서 걸리는 잘못된 약으로 확인한다
    const badMed = { ...med, dose: -1 }
    const result = toBookletInput(makeDraft(), makeRx([badMed]))
    expect(result).toEqual({ ok: false, blockers: [strings.draft.invalidInput] })
  })
})

describe('fieldErrors', () => {
  it('올바른 폼이면 칸 오류가 없다', () => {
    expect(fieldErrors(makeDraft())).toEqual({})
  })

  it('막는 이유를 그 이유가 난 칸에 붙인다', () => {
    const draft = makeDraft({
      memo: ' ',
      lang: '',
      dischargeDate: '2026-02-30',
      nextVisitTime: '25:00',
      wardPhone: '12',
    })

    expect(fieldErrors(draft)).toEqual({
      memo: strings.draft.memoEmpty,
      lang: strings.draft.langMissing,
      dischargeDate: strings.draft.dischargeDateInvalid,
      nextVisitDate: strings.draft.nextVisitDateRequired,
      nextVisitTime: strings.draft.nextVisitTimeInvalid,
      wardPhone: strings.draft.wardPhoneInvalid,
    })
  })

  it('다음 진료 날짜 형식이 틀리면 날짜 칸에 붙인다', () => {
    expect(fieldErrors(makeDraft({ nextVisitDate: '2026-13-01' }))).toEqual({
      nextVisitDate: strings.draft.nextVisitDateInvalid,
    })
  })

  it('병동 전화가 빈 것은 경고라 칸 오류가 아니다', () => {
    expect(fieldErrors(makeDraft({ wardPhone: '' }))).toEqual({})
  })

  it('칸 오류 문구는 validateDraft의 막는 이유와 같다', () => {
    const draft = makeDraft({ memo: '', nextVisitDept: 'IM', wardPhone: 'x' })

    expect(Object.values(fieldErrors(draft))).toEqual(validateDraft(draft).blockers)
  })
})

describe('analyzeDraft', () => {
  it('올바른 폼이면 변환 결과·경고·칸 오류를 한 번에 돌려준다', () => {
    const draft = makeDraft({ wardPhone: '' })
    const rx = makeRx([med])

    const analysis = analyzeDraft(draft, rx)

    expect(analysis.result).toEqual(toBookletInput(draft, rx))
    expect(analysis.result.ok).toBe(true)
    expect(analysis.warnings).toEqual([strings.draft.wardPhoneMissing])
    expect(analysis.fieldErrors).toEqual({})
  })

  it('막는 이유가 있으면 개별 함수와 같은 결과를 돌려준다', () => {
    const draft = makeDraft({ memo: '', nextVisitTime: '10:30', wardPhone: '12' })

    const analysis = analyzeDraft(draft, null)

    expect(analysis.result).toEqual({ ok: false, blockers: validateDraft(draft).blockers })
    expect(analysis.warnings).toEqual(validateDraft(draft).warnings)
    expect(analysis.fieldErrors).toEqual(fieldErrors(draft))
  })
})
