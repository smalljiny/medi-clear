import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Medication } from '../../domain/index.ts'
import { MedPreviewTable } from './MedPreviewTable.tsx'

afterEach(cleanup)

function med(patch: Partial<Medication>): Medication {
  return {
    productName: '리피토정10밀리그램',
    slots: [],
    irregular: false,
    confirmed: false,
    manualFields: [],
    source: 'krcore',
    ...patch,
  }
}

describe('MedPreviewTable', () => {
  it('머리 행에 약 이름·1회 양·하루 횟수·복용 시점·일수를 보인다', () => {
    render(<MedPreviewTable meds={[med({})]} />)

    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent)
    expect(headers).toEqual(['약 이름', '1회 양', '하루 횟수', '복용 시점', '일수'])
  })

  it('약마다 한 행을 보이고 양·단위·횟수·시점·일수를 한국어로 적는다', () => {
    const meds = [
      med({
        dose: 1,
        unitCode: 'TAB',
        frequency: 3,
        slots: [{ slot: 'morning', mealCode: 'AFTER_MEAL' }, { slot: 'bedtime' }],
        days: 30,
      }),
      med({ productName: '타이레놀', dose: 2.5, unitCode: 'mg' }),
    ]
    render(<MedPreviewTable meds={meds} />)

    const rows = screen.getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    const first = within(rows[0] as HTMLElement)
      .getAllByRole('cell')
      .map((td) => td.textContent)
    expect(first).toEqual(['리피토정10밀리그램', '1정', '3번', '아침 식후, 자기 전', '30일'])
    const second = within(rows[1] as HTMLElement)
      .getAllByRole('cell')
      .map((td) => td.textContent)
    // 모르는 단위 코드는 코드 그대로, 빈 값은 "-"
    expect(second).toEqual(['타이레놀', '2.5mg', '-', '-', '-'])
  })

  it('복용 시점은 책자 문장과 같은 순서(아침·점심·저녁·자기 전)로 보인다', () => {
    render(<MedPreviewTable meds={[med({ slots: [{ slot: 'bedtime' }, { slot: 'morning' }] })]} />)

    expect(screen.getByRole('cell', { name: '아침, 자기 전' })).toBeInTheDocument()
  })

  it('양이 없으면 자유 용법 글자를 1회 양 칸에 보인다', () => {
    render(<MedPreviewTable meds={[med({ freeText: '필요할 때 1정' })]} />)

    expect(screen.getByRole('cell', { name: '필요할 때 1정' })).toBeInTheDocument()
  })

  it('약이 없으면 표를 그리지 않는다', () => {
    const { container } = render(<MedPreviewTable meds={[]} />)

    expect(container.querySelector('table')).toBeNull()
  })
})
