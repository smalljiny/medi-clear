// 책자 뷰(spec §3.2): 페이로드 하나를 A4 책자와 환자 화면이 함께 그리는 장 목록으로 바꾼다.
// 순수 함수다. 문장 데이터는 인자로 받아(번들 조회 함수를 쓰지 않는다) 테스트에서 주입할 수 있다.
// 사전에 없는 코드가 하나라도 있으면 뷰를 만들지 않고 빠진 코드 목록을 돌려준다(데이터 버전 차이)
import type { Medication, Section } from '../domain/index.ts'
import { isPlainObject } from '../phrases/consistency.ts'
import type { IngredientIndex } from '../phrases/dictionary.ts'
import { fillDoseWith } from '../phrases/fillDose.ts'
import type { PhraseData } from '../phrases/load.ts'
import { type LanguageFile, SLOT_KEYS } from '../phrases/schema.ts'
import type { BookletPayload, PayloadItem, PayloadMed, PayloadMedId } from './payload.ts'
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

type Lookup = Readonly<Record<string, string>>
type RegularMed = Extract<PayloadMed, { irregular: false }>

const LABEL_KEYS = ['langName', 'disclaimer', 'aiBadge', 'aiNote', 'scanQr'] as const

// 프로토타입 키(`toString` 등)를 값으로 잡지 않는 조회
const own = (table: Lookup, key: string): string | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined

// `fixed`의 점 경로(예: chapters.cover) 문구. 중간 단계가 없거나 문자열이 아니면 undefined
function fixedText(file: LanguageFile, path: string): string | undefined {
  const found = path.split('.').reduce<unknown>((node, key) => {
    return isPlainObject(node) && Object.hasOwn(node, key) ? node[key] : undefined
  }, file.fixed)
  return typeof found === 'string' ? found : undefined
}

/** 페이로드를 장 목록으로 바꾼다. 사전에 없는 코드가 있으면 `{ ok: false, missing }` */
export function buildView(payload: BookletPayload, phrases: PhraseData): BuildViewResult {
  const file = phrases.languages[payload.lang]
  const missing = collectMissing(payload, file, phrases.ingredients)
  if (missing.length > 0) return { ok: false, missing }
  const view: BookletView = {
    lang: payload.lang,
    labels: labels(file),
    chapters: chapters(payload, file, phrases.ingredients),
  }
  return { ok: true, view }
}

// 빠진 코드를 만난 순서(고정 문구 → 문장 → 약)로 중복 없이 모은다
function collectMissing(
  payload: BookletPayload,
  file: LanguageFile,
  ingredients: IngredientIndex,
): string[] {
  const fixedPaths = [...CHAPTER_IDS.map((id) => `chapters.${id}`), ...LABEL_KEYS]
  const fixed = fixedPaths.filter((path) => fixedText(file, path) === undefined)
  const education = payload.sections
    .flatMap((section) => section.items)
    .flatMap((item) =>
      item.k === 'p' && own(file.education, item.code) === undefined ? [item.code] : [],
    )
  const meds = payload.meds.flatMap((med) => medMissing(med, file, ingredients))
  return [
    ...new Set([
      ...fixed.map((path) => `fixed.${path}`),
      ...education.map((code) => `education.${code}`),
      ...meds,
    ]),
  ]
}

// 약 하나에 필요한 사전 성분·단위·시점 이름(시간표 4칸)·식사 조건
function medMissing(med: PayloadMed, file: LanguageFile, ingredients: IngredientIndex): string[] {
  const { id } = med
  const ingredient =
    'atc' in id && !Object.hasOwn(ingredients.entries, id.atc) ? [`ingredients.${id.atc}`] : []
  if (med.irregular) return ingredient
  const unit = own(file.units, med.unitCode) === undefined ? [`units.${med.unitCode}`] : []
  const slots = SLOT_KEYS.filter((key) => own(file.slots, key) === undefined)
  const meals = med.slots.flatMap(({ mealCode }) =>
    mealCode !== undefined && own(file.meals, mealCode) === undefined ? [mealCode] : [],
  )
  return [
    ...ingredient,
    ...unit,
    ...slots.map((key) => `slots.${key}`),
    ...meals.map((code) => `meals.${code}`),
  ]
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
  file: LanguageFile,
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
    { id: 'record', title: title('record') },
    { id: 'help', title: title('help') },
    { id: 'questions', title: title('questions') },
    { id: 'emergency', title: title('emergency') },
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
  if (!('atc' in id)) return id.name
  const entry = Object.hasOwn(ingredients.entries, id.atc) ? ingredients.entries[id.atc] : undefined
  if (entry === undefined) return id.atc
  return payload.lang === 'zh' ? entry.names.innZh : entry.names.inn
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
