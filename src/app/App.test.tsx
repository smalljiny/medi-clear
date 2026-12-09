import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { App } from './App.tsx'

describe('App', () => {
  it('앱 제목을 렌더한다', () => {
    render(<App />)

    expect(screen.getByRole('heading', { level: 1, name: 'MediClear' })).toBeInTheDocument()
  })
})
