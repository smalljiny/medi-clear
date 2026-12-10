import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ko from '../../data/i18n/ko.json'
import { createInitialState, type DraftForm } from '../state.ts'
import { BookletInfoFields } from './BookletInfoFields.tsx'
import type { DraftField } from './draft.ts'

afterEach(() => {
  cleanup()
})

function makeDraft(patch: Partial<DraftForm> = {}): DraftForm {
  return { ...createInitialState({}, '2026-12-10').draft, ...patch }
}

function renderFields(
  draft: DraftForm = makeDraft(),
  errors: Partial<Record<DraftField, string>> = {},
) {
  const onChange = vi.fn()
  render(<BookletInfoFields draft={draft} errors={errors} onChange={onChange} />)
  return { onChange }
}

describe('BookletInfoFields', () => {
  it('퇴원일은 date 칸이고 폼 값(기본 오늘)을 보인다', () => {
    renderFields()

    const discharge = screen.getByLabelText('퇴원일')
    expect(discharge).toHaveAttribute('type', 'date')
    expect(discharge).toHaveValue('2026-12-10')
  })

  it('환자 이름 칸에 "인쇄 표지에만 씁니다" 안내를 설명으로 잇는다', () => {
    renderFields()

    expect(screen.getByLabelText('환자 이름 (선택)')).toHaveAccessibleDescription(
      '인쇄 표지에만 씁니다',
    )
  })

  it('다음 진료 시간은 time 칸이다', () => {
    renderFields()

    expect(screen.getByLabelText('다음 진료 시간')).toHaveAttribute('type', 'time')
    expect(screen.getByLabelText('다음 진료 날짜')).toHaveAttribute('type', 'date')
  })

  it('다음 진료 과 select의 옵션은 빈 값과 고정 과 코드이고 라벨은 ko.json 과 이름이다', () => {
    renderFields()

    const select = screen.getByLabelText('다음 진료 과')
    const options = within(select)
      .getAllByRole('option')
      .map((option) => [option.getAttribute('value'), option.textContent])

    expect(options[0]).toEqual(['', '선택 안 함'])
    expect(options.slice(1).map(([value]) => value)).toEqual([
      'IM',
      'GS',
      'OS',
      'OG',
      'PED',
      'NS',
      'URO',
      'CS',
    ])
    expect(options.slice(1)).toEqual(Object.entries(ko.departments))
  })

  it.each([
    ['퇴원일', 'dischargeDate', '2026-12-11'],
    ['다음 진료 날짜', 'nextVisitDate', '2026-12-24'],
    ['다음 진료 시간', 'nextVisitTime', '10:30'],
    ['다음 진료 과', 'nextVisitDept', 'IM'],
  ] as const)('%s 칸을 바꾸면 그 칸만 올린다', (label, field, value) => {
    const { onChange } = renderFields()

    fireEvent.change(screen.getByLabelText(label), { target: { value } })

    expect(onChange).toHaveBeenCalledWith({ [field]: value })
  })

  it.each([
    ['환자 이름 (선택)', 'patientName'],
    ['알레르기', 'allergies'],
    ['수술·시술', 'procedures'],
    ['병동 전화', 'wardPhone'],
  ] as const)('%s 칸에 적으면 그 칸 값을 올린다', async (label, field) => {
    const { onChange } = renderFields()

    await userEvent.type(screen.getByLabelText(label), 'a')

    expect(onChange).toHaveBeenLastCalledWith({ [field]: 'a' })
  })

  it('폼 값을 각 칸에 보인다', () => {
    renderFields(
      makeDraft({
        patientName: '홍길동',
        nextVisitDate: '2026-12-24',
        nextVisitTime: '09:30',
        nextVisitDept: 'OS',
        allergies: '페니실린',
        procedures: '무릎 수술',
        wardPhone: '02-123-4567',
      }),
    )

    expect(screen.getByLabelText('환자 이름 (선택)')).toHaveValue('홍길동')
    expect(screen.getByLabelText('다음 진료 날짜')).toHaveValue('2026-12-24')
    expect(screen.getByLabelText('다음 진료 시간')).toHaveValue('09:30')
    expect(screen.getByLabelText('다음 진료 과')).toHaveValue('OS')
    expect(screen.getByLabelText('알레르기')).toHaveValue('페니실린')
    expect(screen.getByLabelText('수술·시술')).toHaveValue('무릎 수술')
    expect(screen.getByLabelText('병동 전화')).toHaveValue('02-123-4567')
  })

  it('오류가 없으면 칸에 aria-invalid를 두지 않는다', () => {
    renderFields()

    expect(screen.getByLabelText('퇴원일')).not.toHaveAttribute('aria-invalid')
    expect(screen.getByLabelText('병동 전화')).not.toHaveAccessibleDescription()
  })

  it.each([
    ['퇴원일', 'dischargeDate'],
    ['다음 진료 날짜', 'nextVisitDate'],
    ['다음 진료 시간', 'nextVisitTime'],
    ['병동 전화', 'wardPhone'],
  ] as const)('%s 칸 오류는 aria-invalid와 오류 문구 설명으로 보인다', (label, field) => {
    renderFields(makeDraft(), { [field]: '오류 문구' })

    const input = screen.getByLabelText(label)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('오류 문구')
  })
})
