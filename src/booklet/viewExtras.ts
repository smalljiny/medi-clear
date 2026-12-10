// 책자 뷰의 기록표·도움 전화·질문 쪽·응급 카드(spec §3.2·§3.3).
// buildView(view.ts)가 collectMissing을 통과한 뒤에만 장을 만들고, 필요한 고정 문구 경로도 여기서 정한다
import type { IngredientIndex } from '../phrases/dictionary.ts'
import { type LanguageFile, SLOT_KEYS } from '../phrases/schema.ts'
import type { HelpLine } from './helpLines.ts'
import type { BookletPayload, PayloadMed } from './payload.ts'
import { fixedText, medNameBy, own } from './viewLookup.ts'
import type {
  BilingualText,
  EmergencyChapter,
  HelpChapter,
  QuestionsChapter,
  RecordChapter,
} from './viewTypes.ts'

const RECORD_KEYS = ['date', 'temperature', 'pain', 'dose'] as const
const QUESTION_KEYS = ['q1', 'q2', 'q3'] as const
const EMERGENCY_KEYS = ['procedures', 'meds', 'allergies', 'wardPhone'] as const

// 기록표 줄 수 범위(변경표 A-17)와 질문 쪽 빈 줄 수(spec §3.3)
const RECORD_MIN_ROWS = 7
const RECORD_MAX_ROWS = 14
const QUESTION_BLANK_LINES = 6
const DAY_MS = 24 * 60 * 60 * 1000

// 한국어로 병기하는 고정 문구(질문 쪽·응급 카드)
const BILINGUAL_PATHS = [
  ...QUESTION_KEYS.map((key) => `questions.${key}`),
  ...EMERGENCY_KEYS.map((key) => `emergency.${key}`),
]

/** 책자 언어 파일에서 이 장들이 읽는 fixed 경로 */
export function extraFixedPaths(helpLines: readonly HelpLine[]): string[] {
  return [
    ...RECORD_KEYS.map((key) => `record.${key}`),
    ...helpLines.flatMap((line) => [`help.${line.id}.name`, line.hoursKey]),
    ...BILINGUAL_PATHS,
  ]
}

/** ko 파일에서 읽는 fixed 경로 중 빠진 것(`ko:fixed.<경로>`) */
export function koMissing(ko: LanguageFile): string[] {
  return BILINGUAL_PATHS.filter((path) => fixedText(ko, path) === undefined).map(
    (path) => `ko:fixed.${path}`,
  )
}

export interface ExtraContext {
  readonly payload: BookletPayload
  readonly file: LanguageFile
  readonly ko: LanguageFile
  readonly ingredients: IngredientIndex
  readonly helpLines: readonly HelpLine[]
  readonly title: (id: 'record' | 'help' | 'questions' | 'emergency') => string
}

/** 기록표·도움 전화·질문 쪽·응급 카드 순서의 장 4개 */
export function extraChapters(
  ctx: ExtraContext,
): [RecordChapter, HelpChapter, QuestionsChapter, EmergencyChapter] {
  return [recordChapter(ctx), helpChapter(ctx), questionsChapter(ctx), emergencyChapter(ctx)]
}

// collectMissing을 통과한 뒤에만 불린다. `?? 경로` 대체값은 타입 좁히기용이다
const text = (file: LanguageFile, path: string): string => fixedText(file, path) ?? path

const bilingual = (ctx: ExtraContext, path: string): BilingualText => ({
  text: text(ctx.file, path),
  ko: text(ctx.ko, path),
})

function recordChapter(ctx: ExtraContext): RecordChapter {
  const { file, payload } = ctx
  const rows = recordRowCount(payload.meds)
  return {
    id: 'record',
    title: ctx.title('record'),
    headers: {
      date: text(file, 'record.date'),
      temperature: text(file, 'record.temperature'),
      pain: text(file, 'record.pain'),
      dose: text(file, 'record.dose'),
    },
    slots: SLOT_KEYS.map((slot) => ({ slot, label: own(file.slots, slot) ?? slot })),
    dates: Array.from({ length: rows }, (_, offset) => addDays(payload.dischargeDate, offset)),
  }
}

// 줄 수 = clamp(max(정상 약 days), 7, 14).
// 정상 약은 페이로드의 irregular: false 약(항상 days가 있다)이다. 칸이 비어 뷰에서 이름만 보이는 약도
// 복용 기간은 있으므로 센다(뷰의 MedView 기준이 아니다)
function recordRowCount(meds: readonly PayloadMed[]): number {
  const days = meds.flatMap((med) => (med.irregular ? [] : [med.days]))
  return Math.min(Math.max(RECORD_MIN_ROWS, ...days), RECORD_MAX_ROWS)
}

// YYYY-MM-DD에 하루씩 더한다. UTC 자정 기준으로 계산해 실행 환경 시간대와 무관하다
function addDays(date: string, offset: number): string {
  const start = Date.parse(`${date}T00:00:00Z`)
  return new Date(start + offset * DAY_MS).toISOString().slice(0, 10)
}

function helpChapter(ctx: ExtraContext): HelpChapter {
  return {
    id: 'help',
    title: ctx.title('help'),
    lines: ctx.helpLines.map((line) => ({
      id: line.id,
      name: text(ctx.file, `help.${line.id}.name`),
      hours: text(ctx.file, line.hoursKey),
      tel: line.tel,
    })),
  }
}

function questionsChapter(ctx: ExtraContext): QuestionsChapter {
  return {
    id: 'questions',
    title: ctx.title('questions'),
    questions: QUESTION_KEYS.map((key) => bilingual(ctx, `questions.${key}`)),
    blankLines: QUESTION_BLANK_LINES,
  }
}

// 응급 카드 값은 번역하지 않는 한국어 원문이다. 수술·시술·알레르기는 있을 때만 넣는다
function emergencyChapter(ctx: ExtraContext): EmergencyChapter {
  const { payload } = ctx
  const { procedures, allergies } = payload.emergency
  return {
    id: 'emergency',
    title: ctx.title('emergency'),
    labels: {
      procedures: bilingual(ctx, 'emergency.procedures'),
      meds: bilingual(ctx, 'emergency.meds'),
      allergies: bilingual(ctx, 'emergency.allergies'),
      wardPhone: bilingual(ctx, 'emergency.wardPhone'),
    },
    ...(procedures === undefined ? {} : { procedures }),
    ...(allergies === undefined ? {} : { allergies }),
    // 약 이름: 사전 등재면 한국어 성분명(names.ko), 미등재면 제품명
    meds: payload.meds.map((med) => medNameBy(med.id, ctx.ingredients, (names) => names.ko)),
    wardPhone: payload.wardPhone,
  }
}
