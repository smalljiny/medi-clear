import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EducationChecklist } from './EducationChecklist.tsx'

afterEach(cleanup)

const NO_ALCOHOL_LABEL = '이 약을 먹는 동안 술을 마시지 마세요.'

function Stateful({
  memo,
  initialChecked = [],
  onDismissSpy,
}: {
  memo: string
  initialChecked?: string[]
  onDismissSpy?: (code: string) => void
}) {
  const [checked, setChecked] = useState<readonly string[]>(initialChecked)
  const [dismissed, setDismissed] = useState<readonly string[]>([])
  return (
    <EducationChecklist
      memo={memo}
      meds={[]}
      checkedCodes={checked}
      dismissedCodes={dismissed}
      onChange={setChecked}
      onDismiss={(code) => {
        onDismissSpy?.(code)
        setDismissed((prev) => (prev.includes(code) ? prev : [...prev, code]))
      }}
    />
  )
}

describe('EducationChecklist', () => {
  it('체크박스 15개가 네 묶음(legend 4개)에 EDUCATION_GROUPS 순서로 있다', () => {
    const { container } = render(<Stateful memo="" />)

    expect(screen.getAllByRole('checkbox')).toHaveLength(15)
    const legends = Array.from(container.querySelectorAll('fieldset > legend')).map(
      (legend) => legend.textContent,
    )
    expect(legends).toEqual(['어떻게 먹나', '하면 안 되는 것', '이상하면', '보관'])

    const avoid = screen.getByRole('group', { name: '하면 안 되는 것' })
    expect(within(avoid).getAllByRole('checkbox')).toHaveLength(6)
    expect(within(avoid).getByRole('checkbox', { name: NO_ALCOHOL_LABEL })).toBeInTheDocument()
  })

  it('추천이 없으면 아무것도 체크되지 않고 "추천" 표시가 없다', () => {
    render(<Stateful memo="" />)

    expect(
      screen.getAllByRole('checkbox').filter((box) => (box as HTMLInputElement).checked),
    ).toHaveLength(0)
    expect(screen.queryByText('추천')).not.toBeInTheDocument()
  })

  it('메모에 «술»이 있으면 NO_ALCOHOL이 체크되고 "추천"이 보인다', () => {
    render(<Stateful memo="퇴원 후 술 금지" />)

    expect(screen.getByRole('checkbox', { name: NO_ALCOHOL_LABEL })).toBeChecked()
    expect(screen.getAllByText('추천')).toHaveLength(1)
    expect(screen.getByRole('checkbox', { name: NO_ALCOHOL_LABEL })).toHaveAccessibleDescription(
      '추천',
    )
  })

  it('추천 코드를 해제하면 onDismiss를 부르고, 메모를 바꿔 다시 렌더해도 체크되지 않는다', () => {
    const onDismiss = vi.fn()
    const { rerender } = render(<Stateful memo="술 금지" onDismissSpy={onDismiss} />)
    const box = screen.getByRole('checkbox', { name: NO_ALCOHOL_LABEL })

    fireEvent.click(box)

    expect(onDismiss).toHaveBeenCalledWith('NO_ALCOHOL')
    expect(box).not.toBeChecked()

    rerender(<Stateful memo="술 금지, 운전 금지" onDismissSpy={onDismiss} />)

    expect(screen.getByRole('checkbox', { name: NO_ALCOHOL_LABEL })).not.toBeChecked()
    // 새로 추천된 코드는 체크된다
    expect(
      screen.getByRole('checkbox', {
        name: '이 약은 졸음을 일으킬 수 있습니다. 운전이나 기계 조작을 하지 마세요.',
      }),
    ).toBeChecked()
  })

  it('추천이 아닌 코드를 해제하면 onDismiss를 부르지 않는다', () => {
    const onDismiss = vi.fn()
    render(<Stateful memo="" initialChecked={['WITH_WATER']} onDismissSpy={onDismiss} />)
    const box = screen.getByRole('checkbox', { name: '약은 물 한 컵과 함께 드세요.' })
    expect(box).toBeChecked()

    fireEvent.click(box)

    expect(box).not.toBeChecked()
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('직접 체크하면 onChange로 EDUCATION_GROUPS 순서의 코드 목록을 알린다', () => {
    const onChange = vi.fn()
    render(
      <EducationChecklist
        memo=""
        meds={[]}
        checkedCodes={['AWAY_CHILDREN']}
        dismissedCodes={[]}
        onChange={onChange}
        onDismiss={() => {}}
      />,
    )

    fireEvent.click(screen.getByRole('checkbox', { name: '약은 물 한 컵과 함께 드세요.' }))

    expect(onChange).toHaveBeenCalledWith(['WITH_WATER', 'AWAY_CHILDREN'])
  })

  it('처방 용법 글자(freeText)의 키워드도 추천한다', () => {
    const onChange = vi.fn()
    render(
      <EducationChecklist
        memo=""
        meds={[{ freeText: '자몽 주스 피하기' }]}
        checkedCodes={[]}
        dismissedCodes={[]}
        onChange={onChange}
        onDismiss={() => {}}
      />,
    )

    expect(onChange).toHaveBeenCalledWith(['NO_GRAPEFRUIT'])
    expect(screen.getByText('추천')).toBeInTheDocument()
  })

  it('추천을 이미 반영한 상태면 onChange를 다시 부르지 않는다', () => {
    const onChange = vi.fn()
    render(
      <EducationChecklist
        memo="술"
        meds={[]}
        checkedCodes={['NO_ALCOHOL']}
        dismissedCodes={[]}
        onChange={onChange}
        onDismiss={() => {}}
        keywords={{ NO_ALCOHOL: ['술'] }}
      />,
    )

    expect(onChange).not.toHaveBeenCalled()
  })
})
