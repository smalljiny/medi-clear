import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { StepIndicator } from './StepIndicator.tsx'
import type { View } from './state.ts'

const CASES: [View, string][] = [
  ['input', '입력'],
  ['processing', '입력'],
  ['confirm', '확인'],
  ['output', '출력'],
]

afterEach(cleanup)

describe('StepIndicator', () => {
  it('입력·확인·출력 세 단계를 차례로 보인다', () => {
    render(<StepIndicator view="input" />)

    const nav = screen.getByRole('navigation', { name: '진행 단계' })
    const items = nav.querySelectorAll('li')
    expect([...items].map((item) => item.textContent)).toEqual(['입력', '확인', '출력'])
  })

  it.each(CASES)('%s 화면에서는 aria-current="step"인 항목이 하나이고 "%s"다', (view, label) => {
    const { container } = render(<StepIndicator view={view} />)

    const current = container.querySelectorAll('[aria-current="step"]')
    expect(current).toHaveLength(1)
    expect(current[0]?.textContent).toBe(label)
  })
})
