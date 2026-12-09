// 출력 잠금(FR-10·19, spec §3.6) 계산. 순수 함수이고 입력 state를 바꾸지 않는다
import type {
  BookletCheck,
  CheckResult,
  CheckTarget,
  LockReason,
  Medication,
  Reason,
  Sentence,
} from '../domain/index.ts'
import { type LoadPhrasesResult, loadPhrases, type PhraseData } from '../phrases/index.ts'
import { type CheckState, dedupeReasons, type StatusTarget, statusOf } from './state.ts'

type FileLang = keyof PhraseData['languages']

// 빨강 잠금(red)에 세는 사유: 등급표(statusOf)에서 빨강인 규칙 중 DATA를 뺀 것(G7).
// 등급표에서 파생하므로 새 R 규칙이 생겨도 따로 고칠 목록이 없다
function isLockingRed(reason: Reason): boolean {
  return reason.rule !== 'DATA' && statusOf([reason], 'free') === 'red'
}

// lockReasons 순서
const LOCK_ORDER: readonly LockReason[] = ['unconfirmed', 'red', 'noWardPhone', 'missingTemplate']

/** 문장·행이 쓰는 틀 ID 하나(언어 파일 안 경로)와 그 틀을 쓰는 필드 */
interface TemplateUse {
  readonly section: 'education' | 'units' | 'slots' | 'meals'
  readonly key: string
  readonly field?: string
}

/** 깨진 데이터 범위: 전부(오류 목록 없음) 또는 오류가 난 부분 */
type Broken = 'all' | ReadonlySet<string>

/** 언어별 틀 있음 판정 */
type TemplateCheck = (lang: FileLang, use: TemplateUse) => boolean

/**
 * 출력 잠금을 계산한다(spec §3.6, G7·G8·G9).
 * - `unconfirmed`: 빼지 않은 문장 또는 약 표 행 중 확인 전이 있음
 * - `red`: 빼지 않은 대상에 R 규칙 사유가 있음(DATA 제외)
 * - `noWardPhone`: 병동 전화가 비었거나 공백뿐
 * - `missingTemplate`: 선택 언어·ko·성분 사전 데이터 오류(책자 단위, `missingTemplates`) 또는
 *   문장·행이 쓰는 틀이 없음(그 대상의 `CheckResult`에 DATA 사유)
 * 반환 `results`는 `state.results` 전체에 이번에 계산한 DATA 사유를 합친 목록이다(이전 DATA 사유는 다시 계산한다).
 */
export function computeLock(
  state: CheckState,
  phrases: LoadPhrasesResult = loadPhrases(),
): BookletCheck {
  const { input } = state
  const removedIds = new Set(state.removed.map((entry) => entry.id))
  const visibleSentences = state.sentences.filter((sentence) => !removedIds.has(sentence.id))
  const langs: readonly FileLang[] = [input.lang, 'ko']

  const broken = brokenParts(phrases)
  const missingTemplates = bookletMissing(phrases, broken, langs)
  const hasTemplate = templateCheck(phrases, broken)
  const dataByTarget = dataReasons(visibleSentences, input.meds, langs, hasTemplate)
  const results = mergeData(state, dataByTarget)

  // 빼지 않은 대상의 모든 결과와 문장 자체 사유를 본다(둘이 어긋나거나 결과가 겹쳐도 빨강을 숨기지 않는 쪽)
  const visibleKeys = new Set([
    ...visibleSentences.map((sentence) => keyOf({ kind: 'sentence', id: sentence.id })),
    ...input.meds.map((_med, index) => keyOf({ kind: 'med', index })),
  ])
  const active: Readonly<Record<LockReason, boolean>> = {
    unconfirmed:
      visibleSentences.some((sentence) => !sentence.confirmed) ||
      input.meds.some((med) => !med.confirmed),
    red:
      results.some(
        (result) => visibleKeys.has(keyOf(result.target)) && result.reasons.some(isLockingRed),
      ) || visibleSentences.some((sentence) => sentence.reasons.some(isLockingRed)),
    noWardPhone: input.wardPhone.trim() === '',
    missingTemplate: missingTemplates.length > 0 || dataByTarget.size > 0,
  }
  const lockReasons = LOCK_ORDER.filter((reason) => active[reason])
  return { results, outputLocked: lockReasons.length > 0, lockReasons, missingTemplates }
}

// 깨진 데이터 범위. 오류 목록 없이 깨졌다고만 하면 어느 부분이 깨졌는지 알 수 없으므로 전부로 본다
function brokenParts(phrases: LoadPhrasesResult): Broken | null {
  if (phrases.ok) return null
  if (phrases.errors.length === 0) return 'all'
  return new Set(phrases.errors.map((error) => error.lang))
}

// 책자 단위 틀 누락: 데이터가 깨졌을 때 선택 언어·ko·성분 사전 오류의 `<lang>:<path>`(중복 없음).
// 깨진 범위가 전부면 세 부분 모두 `<lang>:*`로 잠근다
function bookletMissing(
  phrases: LoadPhrasesResult,
  broken: Broken | null,
  langs: readonly FileLang[],
): string[] {
  if (phrases.ok || broken === null) return []
  const relevant = new Set<string>([...langs, 'ingredients'])
  if (broken === 'all') return [...relevant].map((part) => `${part}:*`)
  const ids = phrases.errors
    .filter((error) => relevant.has(error.lang))
    .map((error) => `${error.lang}:${error.path}`)
  return [...new Set(ids)]
}

// 틀 있음 판정. 데이터가 깨졌으면 오류가 난 언어 파일 전체를 쓸 수 없다고 보고,
// 오류가 없는 언어는 데이터가 없어 대조할 수 없으므로 있다고 본다(G9).
// 깨진 범위가 전부면 어느 언어도 믿을 수 없으므로 모든 틀을 없다고 본다
function templateCheck(phrases: LoadPhrasesResult, broken: Broken | null): TemplateCheck {
  if (!phrases.ok) {
    if (broken === 'all') return () => false
    return (lang) => !broken?.has(lang)
  }
  const { languages } = phrases.data
  // 프로토타입 키(`toString` 등)는 없는 것으로 본다
  return (lang, use) => Object.hasOwn(languages[lang][use.section], use.key)
}

// 문장이 쓰는 교육 코드 틀: 코드로 치환된 검수 문장의 code, 체크 근거 문장의 code
function sentenceUses(sentence: Sentence): TemplateUse[] {
  const codes = new Set<string>()
  if (sentence.kind === 'phrase' && sentence.code !== undefined) codes.add(sentence.code)
  if (sentence.evidence.type === 'checked') codes.add(sentence.evidence.code)
  return [...codes].map((code): TemplateUse => ({ section: 'education', key: code }))
}

// 약 표 행이 쓰는 틀: 단위, 칸마다 시점과 식사 조건
function medUses(med: Medication): TemplateUse[] {
  const unit: TemplateUse[] =
    med.unitCode === undefined ? [] : [{ section: 'units', key: med.unitCode, field: 'unitCode' }]
  const slots = med.slots.flatMap(({ slot, mealCode }): TemplateUse[] => {
    const meal: TemplateUse[] =
      mealCode === undefined ? [] : [{ section: 'meals', key: mealCode, field: 'slots' }]
    return [{ section: 'slots', key: slot, field: 'slots' }, ...meal]
  })
  return [...unit, ...slots]
}

// 언어마다(선택 언어 → ko) 없는 틀을 DATA 사유로 만든다
function missingReasons(
  uses: readonly TemplateUse[],
  langs: readonly FileLang[],
  hasTemplate: TemplateCheck,
): Reason[] {
  const reasons = langs.flatMap((lang) =>
    uses
      .filter((use) => !hasTemplate(lang, use))
      .map(
        (use): Reason => ({
          rule: 'DATA',
          message: `문장 틀 없음 — ${lang}:${use.section}.${use.key}`,
          ...(use.field === undefined ? {} : { field: use.field }),
        }),
      ),
  )
  return dedupeReasons(reasons)
}

/** DATA 사유를 받을 대상: 결과 키 → (대상, 사유) */
interface DataEntry {
  readonly target: CheckTarget
  readonly reasons: readonly Reason[]
}

// 대상별 DATA 사유. 약 행의 DATA는 그 행을 근거로 만든 복용 문장(dose)에도 단다
// (그 문장의 문구가 없는 틀로 만들어졌기 때문, Story 9 남은 위험 ②)
function dataReasons(
  sentences: readonly Sentence[],
  meds: readonly Medication[],
  langs: readonly FileLang[],
  hasTemplate: TemplateCheck,
): Map<string, DataEntry> {
  const medData = meds.map((med) => missingReasons(medUses(med), langs, hasTemplate))
  const entries: DataEntry[] = [
    ...sentences.map((sentence): DataEntry => {
      const own = missingReasons(sentenceUses(sentence), langs, hasTemplate)
      const { evidence } = sentence
      const fromRow =
        sentence.kind === 'dose' && evidence.type === 'prescription'
          ? (medData[evidence.medIndex] ?? [])
          : []
      return {
        target: { kind: 'sentence', id: sentence.id },
        reasons: dedupeReasons([...own, ...fromRow]),
      }
    }),
    ...medData.map((reasons, index): DataEntry => ({ target: { kind: 'med', index }, reasons })),
  ]
  return new Map(
    entries
      .filter((entry) => entry.reasons.length > 0)
      .map((entry) => [keyOf(entry.target), entry]),
  )
}

function keyOf(target: CheckTarget): string {
  return target.kind === 'sentence' ? `sentence:${target.id}` : `med:${target.index}`
}

// state.results의 이전 DATA 사유를 지우고 이번 DATA 사유를 더한다(앞선 사유는 남긴다).
// 결과가 없는 DATA 대상은 뒤에 새 결과로 붙인다
function mergeData(state: CheckState, dataByTarget: ReadonlyMap<string, DataEntry>): CheckResult[] {
  const kindOf = statusKinds(state)
  const merged = state.results.map((result) => {
    const key = keyOf(result.target)
    const data = dataByTarget.get(key)?.reasons ?? []
    const hadData = result.reasons.some((reason) => reason.rule === 'DATA')
    if (data.length === 0 && !hadData) return result
    const reasons = dedupeReasons([
      ...result.reasons.filter((reason) => reason.rule !== 'DATA'),
      ...data,
    ])
    return { ...result, status: statusOf(reasons, kindOf(result.target)), reasons }
  })
  const known = new Set(state.results.map((result) => keyOf(result.target)))
  const added = [...dataByTarget.entries()]
    .filter(([key]) => !known.has(key))
    .map(([, entry]): CheckResult => {
      const reasons = [...entry.reasons]
      return { target: entry.target, status: statusOf(reasons, kindOf(entry.target)), reasons }
    })
  return [...merged, ...added]
}

// 결과 대상의 등급 계산 종류. 사라진 문장의 이전 결과는 free처럼(위반 없으면 pass) 본다
function statusKinds(state: CheckState): (target: CheckTarget) => StatusTarget {
  const kinds = new Map(state.sentences.map((sentence) => [sentence.id, sentence.kind]))
  return (target) => (target.kind === 'med' ? 'med' : (kinds.get(target.id) ?? 'free'))
}
