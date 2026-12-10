import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Status } from '../domain/index.ts'
import { StatusBadge } from './StatusBadge.tsx'

const LABELS: [Status, string][] = [
  ['pass', '통과'],
  ['phrase', '검수 문장'],
  ['yellow', '노랑'],
  ['red', '빨강'],
]

afterEach(cleanup)

describe('StatusBadge', () => {
  it.each(LABELS)('%s 상태는 글자 라벨 "%s"를 보인다', (status, label) => {
    const { container } = render(<StatusBadge status={status} />)

    expect(screen.getByText(label)).toBeVisible()
    expect(container.firstElementChild).toHaveClass('status-badge', `status-badge--${status}`)
    expect(container.textContent).not.toContain('✓')
  })

  it('확인한 줄은 ✓와 "확인함"을 함께 보인다', () => {
    const { container } = render(<StatusBadge status="yellow" confirmed />)

    expect(container.textContent).toContain('✓')
    expect(screen.getByText('노랑')).toBeVisible()
    expect(screen.getByText('확인함')).toBeInTheDocument()
    // 숨긴 "확인함"과 상태 라벨이 붙어 읽히지 않는다
    expect(container.textContent).toContain('확인함 노랑')
  })
})
