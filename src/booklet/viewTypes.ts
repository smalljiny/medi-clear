// 책자 뷰 타입(spec §3.2): 페이로드를 A4 책자와 환자 화면이 함께 그리는 장 목록으로 바꾼 결과.
// 장은 id로 구분하는 판별 유니온이다. 뒤 Story가 장에 필드를 더해도 id·title은 그대로 둔다
import type { Lang, SlotName } from '../domain/index.ts'

/** 장 id(책자 순서) */
export const CHAPTER_IDS = [
  'cover',
  'myMeds',
  'myCondition',
  'todoDont',
  'callIf',
  'nextVisit',
  'record',
  'help',
  'questions',
  'emergency',
] as const
export type ChapterId = (typeof CHAPTER_IDS)[number]

/** 채운 문장: 검수 문장(교육 코드 → 책자 언어 문장) 또는 자유 문장(번역문 그대로 + AI 표시) */
export type ViewSentence =
  | { readonly kind: 'phrase'; readonly code: string; readonly text: string }
  | { readonly kind: 'free'; readonly text: string; readonly ai: boolean }

/** 해야 할 것(✓)·안 되는 것(✕) 장의 문장 */
export type TodoDontSentence = ViewSentence & { readonly mark: 'todo' | 'dont' }

/** 시간표 한 칸: 시점 이름, 복용 여부, 식사 조건 문구(복용하고 조건이 있을 때만) */
export interface SlotCell {
  readonly slot: SlotName
  readonly label: string
  readonly taken: boolean
  readonly meal?: string
}

/** 정상 약: 4칸 시간표와 복용 문장 */
export interface RegularMedView {
  readonly irregular: false
  readonly name: string
  readonly doseText: string
  readonly slots: readonly SlotCell[]
  readonly days: number
}

/** 자유 용법 약(또는 시간표를 만들 수 없는 약): 이름과 선택적 자유 용법 문장 */
export interface IrregularMedView {
  readonly irregular: true
  readonly name: string
  readonly text?: string
  readonly ai?: boolean
}

export type MedView = RegularMedView | IrregularMedView

/** 다음 진료(과 이름은 언어 파일에 있을 때만) */
export interface NextVisitView {
  readonly date: string
  readonly time?: string
  readonly deptCode?: string
  readonly deptName?: string
}

interface ChapterBase<Id extends ChapterId> {
  readonly id: Id
  readonly title: string
}

export interface CoverChapter extends ChapterBase<'cover'> {
  readonly dischargeDate: string
  readonly wardPhone: string
}

export interface MyMedsChapter extends ChapterBase<'myMeds'> {
  readonly meds: readonly MedView[]
  /** 메모에서 온 내 약 문장 */
  readonly sentences: readonly ViewSentence[]
}

export interface SentenceChapter<Id extends 'myCondition' | 'callIf'> extends ChapterBase<Id> {
  readonly sentences: readonly ViewSentence[]
}

export interface TodoDontChapter extends ChapterBase<'todoDont'> {
  readonly sentences: readonly TodoDontSentence[]
}

export interface NextVisitChapter extends ChapterBase<'nextVisit'> {
  readonly nextVisit?: NextVisitView
  readonly sentences: readonly ViewSentence[]
}

/** 기록표 열 머리글(책자 언어 fixed.record.*) */
export interface RecordHeaders {
  readonly date: string
  readonly temperature: string
  readonly pain: string
  readonly dose: string
}

/** 기록표 복용 칸 머리글(시점 순서) */
export interface RecordSlotHeader {
  readonly slot: SlotName
  readonly label: string
}

/** 기록표: 퇴원일부터 하루씩 7~14줄(YYYY-MM-DD) */
export interface RecordChapter extends ChapterBase<'record'> {
  readonly headers: RecordHeaders
  readonly slots: readonly RecordSlotHeader[]
  readonly dates: readonly string[]
}

/** 도움 전화 한 줄: 이름·운영 시간은 책자 언어, 번호는 help-lines.json */
export interface HelpLineView {
  readonly id: string
  readonly name: string
  readonly hours: string
  readonly tel: string
}

export interface HelpChapter extends ChapterBase<'help'> {
  readonly lines: readonly HelpLineView[]
}

/** 책자 언어 문구와 같은 키의 한국어 문구(병기) */
export interface BilingualText {
  readonly text: string
  readonly ko: string
}

/** 질문 쪽: 추천 질문 3개(책자 언어 + 한국어)와 적을 빈 줄 수 */
export interface QuestionsChapter extends ChapterBase<'questions'> {
  readonly questions: readonly BilingualText[]
  readonly blankLines: number
}

/** 응급 카드 항목 이름(책자 언어 + 한국어) */
export interface EmergencyLabels {
  readonly procedures: BilingualText
  readonly meds: BilingualText
  readonly allergies: BilingualText
  readonly wardPhone: BilingualText
}

/** 응급 카드: 값은 한국어 원문(수술·시술·알레르기는 있을 때만), 약은 한국어 성분명 또는 제품명 */
export interface EmergencyChapter extends ChapterBase<'emergency'> {
  readonly labels: EmergencyLabels
  readonly procedures?: string
  readonly allergies?: string
  readonly meds: readonly string[]
  readonly wardPhone: string
}

export type Chapter =
  | CoverChapter
  | MyMedsChapter
  | SentenceChapter<'myCondition'>
  | TodoDontChapter
  | SentenceChapter<'callIf'>
  | NextVisitChapter
  | RecordChapter
  | HelpChapter
  | QuestionsChapter
  | EmergencyChapter

/** 책자 전체에 쓰는 고정 문구(책자 언어) */
export interface ViewLabels {
  readonly langName: string
  readonly disclaimer: string
  readonly aiBadge: string
  readonly aiNote: string
  readonly scanQr: string
}

export interface BookletView {
  readonly lang: Lang
  readonly labels: ViewLabels
  readonly chapters: readonly Chapter[]
}

export type BuildViewResult =
  | { readonly ok: true; readonly view: BookletView }
  | { readonly ok: false; readonly missing: readonly string[] }
