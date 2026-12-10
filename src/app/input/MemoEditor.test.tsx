import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoEditor } from './MemoEditor.tsx'

afterEach(cleanup)

function gutterNumbers(container: HTMLElement): string[] {
  const gutter = container.querySelector('.memo-editor__gutter')
  return Array.from(gutter?.querySelectorAll('.memo-editor__line') ?? []).map(
    (line) => line.textContent ?? '',
  )
}

function Stateful({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial)
  return <MemoEditor value={value} onChange={setValue} />
}

describe('MemoEditor', () => {
  it('빈 줄도 세어 줄 번호 1·2·3을 보이고 줄 번호 칸은 aria-hidden이다', () => {
    const { container } = render(<MemoEditor value={'a\n\nb'} onChange={() => {}} />)

    expect(gutterNumbers(container)).toEqual(['1', '2', '3'])
    expect(container.querySelector('.memo-editor__gutter')).toHaveAttribute('aria-hidden', 'true')
  })

  it('접근성 이름 "교육 메모"인 textarea는 wrap="off"다', () => {
    render(<MemoEditor value="" onChange={() => {}} />)

    const textarea = screen.getByRole('textbox', { name: '교육 메모' })
    expect(textarea).toHaveAttribute('wrap', 'off')
    expect(textarea.tagName).toBe('TEXTAREA')
  })

  it('빈 메모도 줄 번호 1을 보인다', () => {
    const { container } = render(<MemoEditor value="" onChange={() => {}} />)

    expect(gutterNumbers(container)).toEqual(['1'])
  })

  it('입력하면 onChange로 새 값을 알린다', () => {
    const onChange = vi.fn()
    render(<MemoEditor value="" onChange={onChange} />)

    fireEvent.change(screen.getByRole('textbox', { name: '교육 메모' }), {
      target: { value: '술 금지' },
    })

    expect(onChange).toHaveBeenCalledWith('술 금지')
  })

  it('입력에 따라 줄 번호 칸이 늘어난다', () => {
    const { container } = render(<Stateful initial="a" />)

    fireEvent.change(screen.getByRole('textbox', { name: '교육 메모' }), {
      target: { value: 'a\nb\nc\nd' },
    })

    expect(gutterNumbers(container)).toEqual(['1', '2', '3', '4'])
  })

  it('textarea를 스크롤하면 줄 번호 목록을 같은 만큼 위로 옮긴다', () => {
    const { container } = render(<MemoEditor value={'a\nb\nc'} onChange={() => {}} />)
    const textarea = screen.getByRole('textbox', { name: '교육 메모' })
    const lines = container.querySelector('.memo-editor__lines') as HTMLElement

    textarea.scrollTop = 40
    fireEvent.scroll(textarea)

    expect(lines.style.transform).toBe('translateY(-40px)')
  })

  it('커서가 있는 줄 번호를 강조한다', () => {
    const { container } = render(<MemoEditor value={'ab\ncd\nef'} onChange={() => {}} />)
    const textarea = screen.getByRole('textbox', { name: '교육 메모' }) as HTMLTextAreaElement

    // 'ab\n' 다음(둘째 줄)의 글자 하나 뒤
    textarea.setSelectionRange(4, 4)
    fireEvent.select(textarea)

    const current = container.querySelectorAll('.memo-editor__line--current')
    expect(current).toHaveLength(1)
    expect(current[0]?.textContent).toBe('2')

    textarea.setSelectionRange(8, 8)
    fireEvent.keyUp(textarea, { key: 'ArrowDown' })
    expect(container.querySelector('.memo-editor__line--current')?.textContent).toBe('3')

    textarea.setSelectionRange(0, 0)
    fireEvent.click(textarea)
    expect(container.querySelector('.memo-editor__line--current')?.textContent).toBe('1')
  })

  it('값이 줄어 커서 줄이 사라져도 마지막 줄을 넘지 않는다', () => {
    const { container, rerender } = render(<MemoEditor value={'a\nb\nc'} onChange={() => {}} />)
    const textarea = screen.getByRole('textbox', { name: '교육 메모' }) as HTMLTextAreaElement
    textarea.setSelectionRange(5, 5)
    fireEvent.select(textarea)

    rerender(<MemoEditor value="a" onChange={() => {}} />)

    expect(container.querySelector('.memo-editor__line--current')?.textContent).toBe('1')
  })
})
