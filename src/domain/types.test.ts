import { describe, expectTypeOf, it } from 'vitest'
import type { z } from 'zod'
import type {
  BookletCheck,
  BookletCheckSchema,
  BookletInput,
  BookletInputSchema,
  CheckResult,
  CheckResultSchema,
  Evidence,
  EvidenceSchema,
  Lang,
  LangSchema,
  Medication,
  MedicationSchema,
  Reason,
  ReasonSchema,
  RuleId,
  RuleIdSchema,
  Section,
  SectionSchema,
  Sentence,
  SentenceSchema,
  Slot,
  SlotSchema,
  Status,
  StatusSchema,
} from './index.ts'

// 내보낸 타입이 스키마의 z.infer와 같은지 확인한다
describe('도메인 타입은 z.infer에서 나온다', () => {
  it('Sentence', () => {
    expectTypeOf<Sentence>().toEqualTypeOf<z.infer<typeof SentenceSchema>>()
  })

  it('Medication', () => {
    expectTypeOf<Medication>().toEqualTypeOf<z.infer<typeof MedicationSchema>>()
  })

  it('BookletInput', () => {
    expectTypeOf<BookletInput>().toEqualTypeOf<z.infer<typeof BookletInputSchema>>()
  })

  it('CheckResult', () => {
    expectTypeOf<CheckResult>().toEqualTypeOf<z.infer<typeof CheckResultSchema>>()
  })

  it('BookletCheck', () => {
    expectTypeOf<BookletCheck>().toEqualTypeOf<z.infer<typeof BookletCheckSchema>>()
  })

  it('보조 타입(Status·Reason·RuleId·Evidence·Lang·Section·Slot)', () => {
    expectTypeOf<Status>().toEqualTypeOf<z.infer<typeof StatusSchema>>()
    expectTypeOf<Reason>().toEqualTypeOf<z.infer<typeof ReasonSchema>>()
    expectTypeOf<RuleId>().toEqualTypeOf<z.infer<typeof RuleIdSchema>>()
    expectTypeOf<Evidence>().toEqualTypeOf<z.infer<typeof EvidenceSchema>>()
    expectTypeOf<Lang>().toEqualTypeOf<z.infer<typeof LangSchema>>()
    expectTypeOf<Section>().toEqualTypeOf<z.infer<typeof SectionSchema>>()
    expectTypeOf<Slot>().toEqualTypeOf<z.infer<typeof SlotSchema>>()
  })

  it('타입이 스펙 계약의 리터럴 값과 맞다', () => {
    expectTypeOf<Lang>().toEqualTypeOf<'en' | 'zh' | 'vi' | 'th'>()
    expectTypeOf<Status>().toEqualTypeOf<'pass' | 'phrase' | 'yellow' | 'red'>()
    expectTypeOf<Medication['source']>().toEqualTypeOf<'krcore' | 'pdf' | 'text'>()
    expectTypeOf<Medication['slotsDefaulted']>().toEqualTypeOf<boolean | undefined>()
    expectTypeOf<BookletCheck['lockReasons']>().toEqualTypeOf<
      ('unconfirmed' | 'red' | 'noWardPhone' | 'missingTemplate')[]
    >()
    expectTypeOf<CheckResult['target']>().toEqualTypeOf<
      { kind: 'sentence'; id: string } | { kind: 'med'; index: number }
    >()
  })
})
