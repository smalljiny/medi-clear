import { describe, expect, it } from 'vitest'
import {
  LangSchema,
  ReasonSchema,
  RuleIdSchema,
  SectionSchema,
  SlotSchema,
  StatusSchema,
} from './common.ts'

const RULE_IDS = [
  'R1',
  'R2m',
  'R2t',
  'R2b',
  'R3m',
  'R3b',
  'R4',
  'Y1',
  'Y2',
  'Y3',
  'Y4',
  'Y5',
  'Y6',
  'Y7',
  'DATA',
  'EXC',
]

describe('LangSchema', () => {
  it.each(['en', 'zh', 'vi', 'th'])('%s를 허용한다', (lang) => {
    expect(LangSchema.safeParse(lang).success).toBe(true)
  })

  it.each(['ko', 'ja', ''])('허용 밖 언어 %s를 거부한다', (lang) => {
    expect(LangSchema.safeParse(lang).success).toBe(false)
  })
})

describe('StatusSchema', () => {
  it.each(['pass', 'phrase', 'yellow', 'red'])('%s를 허용한다', (status) => {
    expect(StatusSchema.safeParse(status).success).toBe(true)
  })

  it('허용 밖 상태를 거부한다', () => {
    expect(StatusSchema.safeParse('green').success).toBe(false)
  })
})

describe('RuleIdSchema', () => {
  it('16개 규칙 ID를 정의한다', () => {
    expect(RuleIdSchema.options).toHaveLength(16)
  })

  it.each(RULE_IDS)('%s를 허용한다', (rule) => {
    expect(RuleIdSchema.safeParse(rule).success).toBe(true)
  })

  it.each(['Y8', 'R5', 'r1', ''])('허용 밖 규칙 ID %s를 거부한다', (rule) => {
    expect(RuleIdSchema.safeParse(rule).success).toBe(false)
  })
})

describe('SectionSchema', () => {
  it.each(['myMeds', 'myCondition', 'todo', 'dont', 'callIf', 'nextVisit'])(
    '%s를 허용한다',
    (section) => {
      expect(SectionSchema.safeParse(section).success).toBe(true)
    },
  )

  it('허용 밖 섹션을 거부한다', () => {
    expect(SectionSchema.safeParse('extra').success).toBe(false)
  })
})

describe('SlotSchema', () => {
  it('slot만 있는 칸을 허용한다', () => {
    expect(SlotSchema.safeParse({ slot: 'morning' }).success).toBe(true)
  })

  it('mealCode가 있는 칸을 허용한다', () => {
    expect(SlotSchema.safeParse({ slot: 'bedtime', mealCode: 'afterMeal' }).success).toBe(true)
  })

  it.each(['morning', 'noon', 'evening', 'bedtime'])('slot %s를 허용한다', (slot) => {
    expect(SlotSchema.safeParse({ slot }).success).toBe(true)
  })

  it('허용 밖 slot을 거부한다', () => {
    expect(SlotSchema.safeParse({ slot: 'midnight' }).success).toBe(false)
  })

  it('slot 누락을 거부한다', () => {
    expect(SlotSchema.safeParse({ mealCode: 'afterMeal' }).success).toBe(false)
  })
})

describe('ReasonSchema', () => {
  it('field 없는 사유를 허용한다', () => {
    expect(ReasonSchema.safeParse({ rule: 'R1', message: '숫자 불일치' }).success).toBe(true)
  })

  it('field가 있는 사유를 허용한다', () => {
    expect(ReasonSchema.safeParse({ rule: 'Y2', message: '범위 밖', field: 'days' }).success).toBe(
      true,
    )
  })

  it('rule 누락을 거부한다', () => {
    expect(ReasonSchema.safeParse({ message: '사유' }).success).toBe(false)
  })

  it('message 누락을 거부한다', () => {
    expect(ReasonSchema.safeParse({ rule: 'R1' }).success).toBe(false)
  })

  it('허용 밖 rule을 거부한다', () => {
    expect(ReasonSchema.safeParse({ rule: 'Y8', message: '사유' }).success).toBe(false)
  })
})
