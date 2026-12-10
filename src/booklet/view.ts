// 책자 뷰(spec §3.2): 페이로드 하나를 A4 책자와 환자 화면이 함께 그리는 장 목록으로 바꾼다.
// 순수 함수다. 문장 데이터는 인자로 받아(번들 조회 함수를 쓰지 않는다) 테스트에서 주입할 수 있다.
// 사전에 없는 코드가 하나라도 있으면 뷰를 만들지 않고 빠진 코드 목록을 돌려준다(데이터 버전 차이)
import type { Medication, Section } from '../domain/index.ts'
import type { IngredientIndex } from '../phrases/dictionary.ts'
import { fillDoseWith } from '../phrases/fillDose.ts'
import type { PhraseData } from '../phrases/load.ts'
import { type LanguageFile, SLOT_KEYS } from '../phrases/schema.ts'
import { HELP_LINES, type HelpLine } from './helpLines.ts'
import type { BookletPayload, PayloadItem, PayloadMed, PayloadMedId } from './payload.ts'
import { extraChapters, extraFixedPaths, koMissing } from './viewExtras.ts'
import { fixedText, medNameBy, own } from './viewLookup.ts'
import {
  type BookletView,
  type BuildViewResult,
  CHAPTER_IDS,
  type Chapter,
  type ChapterId,
  type MedView,
  type NextVisitView,
  type SlotCell,
  type TodoDontSentence,
  type ViewLabels,
  type ViewSentence,
} from './viewTypes.ts'

type RegularMed = Extract<PayloadMed, { irregular: false }>

const LABEL_KEYS = ['langName', 'disclaimer', 'aiBadge', 'aiNote', 'scanQr'] as const

/**
 * 페이로드를 장 목록으로 바꾼다. 사전에 없는 코드가 있으면 `{ ok: false, missing }`.
 * 도움 전화 목록은 기본이 번들 help-lines.json이고, 테스트에서 주입할 수 있다
 */
export function buildView(
  payload: BookletPayload,
  phrases: PhraseData,
  helpLines: readonly HelpLine[] = HELP_LINES,
): BuildViewResult {
  const file = phrases.languages[payload.lang]
  const sources: Sources = { file, ko: phrases.languages.ko, helpLines }
  const missing = collectMissing(payload, sources, phrases.ingredients)
  if (missing.length > 0) return { ok: false, missing }
  const view: BookletView = {
    lang: payload.lang,
    labels: labels(file),
    chapters: chapters(payload, sources, phrases.ingredients),
  }
  return { ok: true, view }
}

// 책자 언어 파일·병기용 ko 파일·도움 전화 목록
interface Sources {
  readonly file: LanguageFile
  readonly ko: LanguageFile
  readonly helpLines: readonly HelpLine[]
}

// 빠진 코드를 만난 순서(책자 언어 고정 문구 → ko 고정 문구 → 문장 → 약)로 중복 없이 모은다.
// 책자 언어는 ko가 아니므로(LangSchema) ko 파일 경로는 `ko:fixed.<경로>`로 따로 적는다
function collectMissing(
  payload: BookletPayload,
  { file, ko, helpLines }: Sources,
  ingredients: IngredientIndex,
): string[] {
  const fixedPaths = [
    ...CHAPTER_IDS.map((id) => `chapters.${id}`),
    ...LABEL_KEYS,
    ...extraFixedPaths(helpLines),
  ]
  const fixed = fixedPaths.filter((path) => fixedText(file, path) === undefined)
  const education = payload.sections
    .flatMap((section) => section.items)
    .flatMap((item) =>
      item.k === 'p' && own(file.education, item.code) === undefined ? [item.code] : [],
    )
  // 시점 이름은 약 시간표뿐 아니라 기록표 머리글에도 쓰므로 약 구성과 관계없이 항상 검사한다
  const slots = SLOT_KEYS.filter((key) => own(file.slots, key) === undefined)
  const meds = payload.meds.flatMap((med) => medMissing(med, file, ingredients))
  return [
    ...new Set([
      ...fixed.map((path) => `fixed.${path}`),
      ...koMissing(ko),
      ...slots.map((key) => `slots.${key}`),
      ...education.map((code) => `education.${code}`),
      ...meds,
    ]),
  ]
}

// 약 하나에 필요한 사전 성분·단위·식사 조건(시점 이름은 collectMissing이 항상 검사한다)
function medMissing(med: PayloadMed, file: LanguageFile, ingredients: IngredientIndex): string[] {
  const { id } = med
  const ingredient =
    'atc' in id && !Object.hasOwn(ingredients.entries, id.atc) ? [`ingredients.${id.atc}`] : []
  if (med.irregular) return ingredient
  const unit = own(file.units, med.unitCode) === undefined ? [`units.${med.unitCode}`] : []
  const meals = med.slots.flatMap(({ mealCode }) =>
    mealCode !== undefined && own(file.meals, mealCode) === undefined ? [mealCode] : [],
  )
  return [...ingredient, ...unit, ...meals.map((code) => `meals.${code}`)]
}

// 아래 함수들은 collectMissing을 통과한 뒤에만 불린다. `?? 키` 대체값은 타입 좁히기용이다
function labels(file: LanguageFile): ViewLabels {
  const text = (key: (typeof LABEL_KEYS)[number]) => fixedText(file, key) ?? key
  return {
    langName: text('langName'),
    disclaimer: text('disclaimer'),
    aiBadge: text('aiBadge'),
    aiNote: text('aiNote'),
    scanQr: text('scanQr'),
  }
}

function chapters(
  payload: BookletPayload,
  { file, ko, helpLines }: Sources,
  ingredients: IngredientIndex,
): Chapter[] {
  const title = (id: ChapterId) => fixedText(file, `chapters.${id}`) ?? id
  const sentencesOf = (section: Section) => sectionSentences(payload, section, file)
  const marked = (mark: TodoDontSentence['mark']): TodoDontSentence[] =>
    sentencesOf(mark).map((sentence) => ({ mark, ...sentence }))
  const meds = payload.meds.map((med) => medView(med, file, medName(med.id, payload, ingredients)))
  const nextVisit = nextVisitView(payload, file)
  return [
    {
      id: 'cover',
      title: title('cover'),
      dischargeDate: payload.dischargeDate,
      wardPhone: payload.wardPhone,
    },
    { id: 'myMeds', title: title('myMeds'), meds, sentences: sentencesOf('myMeds') },
    { id: 'myCondition', title: title('myCondition'), sentences: sentencesOf('myCondition') },
    { id: 'todoDont', title: title('todoDont'), sentences: [...marked('todo'), ...marked('dont')] },
    { id: 'callIf', title: title('callIf'), sentences: sentencesOf('callIf') },
    {
      id: 'nextVisit',
      title: title('nextVisit'),
      ...(nextVisit === undefined ? {} : { nextVisit }),
      sentences: sentencesOf('nextVisit'),
    },
    ...extraChapters({ payload, file, ko, ingredients, helpLines, title }),
  ]
}

// 한 항목(section)의 문장을 책자 언어로 채운다. 항목이 없으면 빈 목록.
// 디코드한 페이로드에 같은 항목이 여러 번 와도 collectMissing과 같은 기준으로 모두 그린다
function sectionSentences(
  payload: BookletPayload,
  section: Section,
  file: LanguageFile,
): ViewSentence[] {
  const items = payload.sections.filter((s) => s.section === section).flatMap((s) => s.items)
  return items.map((item) => toSentence(item, file))
}

function toSentence(item: PayloadItem, file: LanguageFile): ViewSentence {
  if (item.k === 'f') return { kind: 'free', text: item.text, ai: item.ai }
  return { kind: 'phrase', code: item.code, text: own(file.education, item.code) ?? item.code }
}

// 약 이름: 사전 등재면 zh는 innZh·그 밖은 inn, 미등재면 제품명
function medName(id: PayloadMedId, payload: BookletPayload, ingredients: IngredientIndex): string {
  return medNameBy(id, ingredients, (names) => (payload.lang === 'zh' ? names.innZh : names.inn))
}

// 정상 약은 시간표와 복용 문장, 자유 용법 약은 이름 + 자유 용법 문장.
// 칸이 비어 복용 문장을 만들 수 없는 정상 약은 값이 빠진 약처럼 이름만 보인다(spec §3.1 C-18과 같은 처리)
function medView(med: PayloadMed, file: LanguageFile, name: string): MedView {
  if (med.irregular) {
    return {
      irregular: true,
      name,
      ...(med.text === undefined ? {} : { text: med.text }),
      ...(med.ai === undefined ? {} : { ai: med.ai }),
    }
  }
  const dose = fillDoseWith(file, toMedication(med))
  if (!dose.ok) return { irregular: true, name }
  return {
    irregular: false,
    name,
    doseText: dose.text,
    slots: slotTable(file, med.slots),
    days: med.days,
  }
}

// 페이로드 정상 약 → fillDoseWith가 받는 Medication 형태(복용 문장에 쓰지 않는 필드는 기본값)
function toMedication(med: RegularMed): Medication {
  return {
    productName: '',
    dose: med.dose,
    unitCode: med.unitCode,
    frequency: med.frequency,
    // fillDoseWith는 칸을 읽기만 한다(정렬은 복사본으로 한다)
    slots: med.slots,
    days: med.days,
    irregular: false,
    confirmed: true,
    manualFields: [],
    source: 'text',
  }
}

// 시점 순서의 4칸. 복용하는 칸에 식사 조건이 있으면 그 문구를 둔다
function slotTable(file: LanguageFile, slots: RegularMed['slots']): SlotCell[] {
  return SLOT_KEYS.map((key): SlotCell => {
    const label = own(file.slots, key) ?? key
    const found = slots.find((s) => s.slot === key)
    if (found === undefined) return { slot: key, label, taken: false }
    const meal = found.mealCode === undefined ? undefined : own(file.meals, found.mealCode)
    return { slot: key, label, taken: true, ...(meal === undefined ? {} : { meal }) }
  })
}

// 다음 진료: 과 이름은 언어 파일 departments에 있을 때만 붙인다
function nextVisitView(payload: BookletPayload, file: LanguageFile): NextVisitView | undefined {
  const visit = payload.nextVisit
  if (visit === undefined) return undefined
  const deptName = visit.deptCode === undefined ? undefined : own(file.departments, visit.deptCode)
  return { ...visit, ...(deptName === undefined ? {} : { deptName }) }
}
