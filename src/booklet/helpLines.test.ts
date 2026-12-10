// 도움 전화 데이터(help-lines.json) 스키마 테스트
import { describe, expect, it } from 'vitest'
import bundled from '../data/help-lines.json'
import { HELP_LINES, HelpLinesSchema } from './helpLines.ts'

const VALID = [
  { id: '1345', tel: '1345', hoursKey: 'help.1345.hours' },
  { id: 'danuri', tel: '1577-1366', hoursKey: 'help.danuri.hours' },
  { id: '119', tel: '119', hoursKey: 'help.119.hours' },
]

describe('help-lines.json', () => {
  it('번들 JSON이 스키마를 통과한다', () => {
    expect(HelpLinesSchema.safeParse(bundled).success).toBe(true)
  })

  it('HELP_LINES는 1345·다누리·119 순서와 전화번호를 담는다', () => {
    expect(HELP_LINES).toEqual(VALID)
  })
})

describe('HelpLinesSchema', () => {
  it('정상 목록을 통과시킨다', () => {
    expect(HelpLinesSchema.safeParse(VALID).success).toBe(true)
  })

  it.each([
    ['배열이 아님', { id: '1345' }],
    ['알 수 없는 id', [{ id: '112', tel: '112', hoursKey: 'help.112.hours' }]],
    ['tel 없음', [{ id: '1345', hoursKey: 'help.1345.hours' }]],
    ['빈 tel', [{ id: '1345', tel: '', hoursKey: 'help.1345.hours' }]],
    ['hoursKey가 id와 맞지 않음', [{ id: '1345', tel: '1345', hoursKey: 'help.119.hours' }]],
    ['모르는 필드', [{ id: '1345', tel: '1345', hoursKey: 'help.1345.hours', extra: 1 }]],
    ['id 중복', [VALID[0], VALID[0]]],
  ])('%s → 실패', (_name, raw) => {
    expect(HelpLinesSchema.safeParse(raw).success).toBe(false)
  })
})
