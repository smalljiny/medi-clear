// App 통합: [책자 만들기] → 처리 화면 → 성공이면 확인 화면, 실패면 입력을 그대로 둔 채 오류와 [다시 시도]
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type Medication, MedicationSchema } from '../domain/index.ts'
import type { ApiErrorKind, RunPipelineOptions, RunPipelineResult } from '../pipeline/index.ts'
import { unlockedCheckState } from '../test/checkStateFixture.ts'
import { App } from './App.tsx'
import { type AppState, createInitialState, type DraftForm } from './state.ts'
import type { RunPipelineFn } from './useRunPipeline.ts'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
})

// ex01 처방 첫 행(텍스트 처방)
function exampleMed(): Medication {
  const clean: unknown = JSON.parse(
    readFileSync(join(import.meta.dirname, '../../fixtures/examples/ex01/clean.json'), 'utf8'),
  )
  const meds = (clean as { input: { meds: unknown[] } }).input.meds
  return MedicationSchema.parse(meds[0])
}

const DRAFT: DraftForm = {
  memo: '혈압약은 매일 아침 같은 시간에 드세요.',
  lang: 'en',
  checkedCodes: ['AWAY_CHILDREN'],
  dischargeDate: '2026-12-09',
  patientName: '홍길동',
  nextVisitDate: '2026-12-23',
  nextVisitTime: '10:30',
  nextVisitDept: 'IM',
  allergies: '페니실린',
  procedures: '없음',
  wardPhone: '02-1234-5678',
}

function filledState(): AppState {
  const med = exampleMed()
  return {
    ...createInitialState({}, '2026-12-09'),
    draft: DRAFT,
    rx: {
      source: 'text',
      meds: [med],
      errors: [],
      sourceText: med.sourceText ?? '',
      removedCount: 0,
    },
  }
}

function failing(kind: ApiErrorKind) {
  return vi.fn<RunPipelineFn>(async () => ({ ok: false, error: { kind } }))
}

function buildButton() {
  return screen.getByRole('button', { name: '책자 만들기' })
}

function expectInputKept(): void {
  expect(screen.getByRole('heading', { level: 1, name: '교육 메모 입력' })).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: '교육 메모' })).toHaveValue(DRAFT.memo)
  expect(screen.getByRole('radio', { name: '영어 (en)' })).toBeChecked()
  expect(
    screen.getByRole('checkbox', { name: '약은 어린이 손이 닿지 않는 곳에 두세요.' }),
  ).toBeChecked()
  expect(screen.getByRole('table', { name: '약 표 미리보기' })).toHaveTextContent(
    '노바스크정5밀리그램',
  )
  expect(screen.getByLabelText('퇴원일')).toHaveValue(DRAFT.dischargeDate)
  expect(screen.getByLabelText(/환자 이름/)).toHaveValue(DRAFT.patientName)
  expect(screen.getByLabelText('다음 진료 날짜')).toHaveValue(DRAFT.nextVisitDate)
  expect(screen.getByLabelText('다음 진료 시간')).toHaveValue(DRAFT.nextVisitTime)
  expect(screen.getByLabelText('다음 진료 과')).toHaveValue(DRAFT.nextVisitDept)
  expect(screen.getByLabelText('알레르기')).toHaveValue(DRAFT.allergies)
  expect(screen.getByLabelText('수술·시술')).toHaveValue(DRAFT.procedures)
  expect(screen.getByLabelText('병동 전화')).toHaveValue(DRAFT.wardPhone)
}

describe('App 처리 흐름', () => {
  it('[책자 만들기]를 누르면 처리 화면에 단계와 완료 문장 수를 보인다', async () => {
    let options: RunPipelineOptions = {}
    const run = vi.fn<RunPipelineFn>((_input, opts) => {
      options = opts ?? {}
      return new Promise<RunPipelineResult>(() => {})
    })
    render(<App initialState={filledState()} runPipeline={run} />)

    await userEvent.click(buildButton())

    expect(
      screen.getByRole('heading', { level: 1, name: '안내책자 만드는 중' }),
    ).toBeInTheDocument()
    act(() => options.onProgress?.({ stage: 'translate', done: 3, total: 7 }))
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent('번역 3/7 문장')
  })

  it('성공하면 확인 화면으로 넘어간다', async () => {
    const run = vi.fn<RunPipelineFn>(async () => ({ ok: true, state: unlockedCheckState() }))
    render(<App initialState={filledState()} runPipeline={run} />)

    await userEvent.click(buildButton())

    expect(await screen.findByRole('heading', { level: 1, name: '번역 확인' })).toBeInTheDocument()
  })

  it.each([
    ['timeout', '60초 안에 응답이 없었습니다'],
    ['rateLimited', '잠시 후 다시 시도해 주세요'],
    ['network', '인터넷 연결을 확인해 주세요'],
    ['aiFailed', '책자를 만들지 못했습니다. 다시 시도해 주세요'],
  ] as const)(
    '%s 실패면 입력 화면으로 돌아가 "%s"를 보이고 입력을 그대로 둔다',
    async (kind, message) => {
      render(<App initialState={filledState()} runPipeline={failing(kind)} />)

      await userEvent.click(buildButton())

      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent(message)
      expect(screen.getByRole('button', { name: '다시 시도' })).toBeEnabled()
      expectInputKept()
    },
  )

  it('[다시 시도]는 같은 BookletInput으로 runPipeline을 다시 부른다', async () => {
    const run = failing('rateLimited')
    render(<App initialState={filledState()} runPipeline={run} />)
    await userEvent.click(buildButton())

    await userEvent.click(await screen.findByRole('button', { name: '다시 시도' }))

    expect(run).toHaveBeenCalledTimes(2)
    expect(run.mock.calls[1]?.[0]).toEqual(run.mock.calls[0]?.[0])
    expect(run.mock.calls[0]?.[0]).toMatchObject({
      memo: DRAFT.memo,
      checkedCodes: DRAFT.checkedCodes,
      nextVisit: { date: '2026-12-23', time: '10:30', deptCode: 'IM' },
    })
  })

  it('처리 전에는 오류 안내가 없다', () => {
    render(<App initialState={filledState()} runPipeline={failing('network')} />)

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '다시 시도' })).not.toBeInTheDocument()
  })
})
