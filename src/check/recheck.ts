// 다시 검사(spec §3.5): [고치기]·[빼기]·[되돌리기]로 바뀐 대상만 다시 판정하고 확인 상태를 되돌린다.
//   문장: 그 문장만 단계 A, 확인 전. 메모 줄: 그 줄을 근거로 쓰는 문장만 단계 A, 확인 전.
//   약 표 행: 그 행의 R4·Y1~Y6, 복용 문장·자유 용법 문장 다시 만들기, 행과 그 행 근거 문장 확인 전.
//   [빼기]·[되돌리기]: 판정·확인 상태는 그대로 두고 뺀 문장 목록과 체크 코드만 바꾼다(G12).
// 번역·역번역 다시 요청은 #4가 하고, 그 결과로 checkStageB를 다시 부른다(G6).
// AI·네트워크·시간에 의존하지 않는 순수 함수이며 입력을 바꾸지 않는다.
import type { CheckResult, Medication, Sentence } from '../domain/index.ts'
import { fillDose } from '../phrases/index.ts'
import {
  checkMedA,
  checkSentenceA,
  keptStageBReasons,
  phraseKoLookup,
  type StageAOptions,
  sentenceResult,
} from './stageA.ts'
import { Y5_FORWARD } from './stageB.ts'
import {
  type Change,
  type CheckState,
  isBlank,
  MedFieldsSchema,
  syncSentence,
  upsertResults,
} from './state.ts'

/** recheck의 반환값. `results`는 이번 호출이 다시 계산한 결과만 담는다(G4) */
export interface RecheckOutput {
  readonly state: CheckState
  readonly results: CheckResult[]
}

type ChangeOf<K extends Change['kind']> = Extract<Change, { kind: K }>

// 의료진이 고칠 수 있는 약 표 행 필드(ChangeSchema의 med.fields에서 얻는다)
const MED_FIELDS = MedFieldsSchema.keyof().options

/**
 * 바뀐 대상만 다시 판정한다(spec §3.5). 입력 `state`를 바꾸지 않고 새 상태를 돌려준다.
 * 대상이 없거나(없는 문장 id·행 index, 범위 밖 메모 줄·줄바꿈이 든 메모 줄, 이미 뺀 문장 빼기, 빼지 않은 문장 되돌리기)
 * 할 일이 없으면 입력 `state`를 그대로, `results: []`로 돌려준다.
 */
export function recheck(
  state: CheckState,
  change: Change,
  options: StageAOptions = {},
): RecheckOutput {
  switch (change.kind) {
    case 'sentence':
      return recheckSentence(state, change, options)
    case 'memoLine':
      return recheckMemoLine(state, change, options)
    case 'med':
      return recheckMed(state, change, options)
    case 'remove':
      return removeSentence(state, change)
    case 'restore':
      return restoreSentence(state, change)
  }
}

function unchanged(state: CheckState): RecheckOutput {
  return { state, results: [] }
}

// ── 공통: 문장 하나 다시 판정 ──────────────────────────────

/**
 * 문장 하나를 단계 A로 다시 판정하고 확인 전으로 되돌린다.
 * `retranslate`이면 free 문장의 번역을 지우고 forwardFailed + Y5로 둔다(G6).
 * 아니면 free 문장의 이전 단계 B 사유를 남긴다(번역문이 그대로이므로, G5).
 */
function rejudge(
  sentence: Sentence,
  memo: string,
  options: StageAOptions,
  retranslate: boolean,
): { sentence: Sentence; result: CheckResult } {
  const base = retranslate && sentence.kind === 'free' ? clearTranslation(sentence) : sentence
  const stageB = base.kind === 'free' && retranslate ? [Y5_FORWARD] : keptStageBReasons(base)
  const result = sentenceResult(base, checkSentenceA(base, memo, options).reasons, stageB)
  return { sentence: { ...syncSentence(base, result), confirmed: false }, result }
}

function clearTranslation(sentence: Sentence): Sentence {
  return { ...withoutTranslation(sentence), translateState: 'forwardFailed' }
}

// 번역·역번역 필드를 뺀 문장
function withoutTranslation(sentence: Sentence): Omit<Sentence, 'translated' | 'backTranslated'> {
  const { translated: _translated, backTranslated: _backTranslated, ...rest } = sentence
  return rest
}

/** 다시 판정한 문장들을 상태에 넣는다(다른 문장·결과는 그대로) */
function withSentences(
  state: CheckState,
  rejudged: readonly { sentence: Sentence; result: CheckResult }[],
): CheckState {
  const byId = new Map(rejudged.map((entry) => [entry.sentence.id, entry.sentence]))
  return {
    ...state,
    sentences: state.sentences.map((sentence) => byId.get(sentence.id) ?? sentence),
    results: upsertResults(
      state.results,
      rejudged.map((entry) => entry.result),
    ),
  }
}

// ── 문장 ─────────────────────────────────────────────────

// 검수 문장 코드를 고르면 그 코드의 검수 문장(번역 필요 없음), 한국어를 고치면 free 문장이 된다.
// 근거 줄을 고르면 메모 근거 문장이 된다(현재 메모 줄 중 선택, spec §3.5)
function recheckSentence(
  state: CheckState,
  change: ChangeOf<'sentence'>,
  options: StageAOptions,
): RecheckOutput {
  const sentence = state.sentences.find((s) => s.id === change.id)
  if (sentence === undefined) return unchanged(state)
  const withEvidence: Sentence =
    change.evidenceLines === undefined
      ? sentence
      : { ...sentence, evidence: { type: 'memo', lines: [...change.evidenceLines] } }

  const { edited, retranslate } = applySentenceText(withEvidence, change, options)
  const entry = rejudge(edited, state.input.memo, options, retranslate)
  return { state: withSentences(state, [entry]), results: [entry.result] }
}

function applySentenceText(
  sentence: Sentence,
  change: ChangeOf<'sentence'>,
  options: StageAOptions,
): { edited: Sentence; retranslate: boolean } {
  if (change.code !== undefined) {
    const ko = phraseKoLookup(options)(change.code) ?? change.ko ?? sentence.ko
    return {
      edited: {
        ...withoutTranslation(sentence),
        kind: 'phrase',
        code: change.code,
        ko,
        aiTranslated: false,
        translateState: 'notNeeded',
      },
      retranslate: false,
    }
  }
  if (change.ko === undefined || change.ko === sentence.ko) {
    return { edited: sentence, retranslate: false }
  }
  // 검수·복용 문장의 한국어를 고치면 코드 없는 free 문장이 되고 AI 번역을 다시 받는다
  const { code: _code, ...rest } = sentence
  return {
    edited: { ...rest, kind: 'free', ko: change.ko, aiTranslated: true },
    retranslate: true,
  }
}

// ── 메모 줄 ───────────────────────────────────────────────

// 줄 수정(0..줄 수-1)·추가(줄 수). 그 밖은 상태 그대로(G12). 번역은 바뀌지 않으므로 단계 B 사유를 남긴다.
// 줄바꿈이 든 text도 상태 그대로다: 뒤 줄 번호가 밀려 다른 문장의 근거가 다시 판정 없이 바뀌기 때문이다
// (이전 통과·확인이 남아 빨강을 놓친다)
function recheckMemoLine(
  state: CheckState,
  change: ChangeOf<'memoLine'>,
  options: StageAOptions,
): RecheckOutput {
  const lines = state.input.memo.split('\n')
  if (change.line < 0 || change.line > lines.length || change.text.includes('\n')) {
    return unchanged(state)
  }
  const nextLines =
    change.line === lines.length
      ? [...lines, change.text]
      : lines.map((line, index) => (index === change.line ? change.text : line))
  const memo = nextLines.join('\n')
  const rejudged = state.sentences
    .filter(
      (sentence) =>
        sentence.evidence.type === 'memo' && sentence.evidence.lines.includes(change.line),
    )
    .map((sentence) => rejudge(sentence, memo, options, false))
  const next = withSentences({ ...state, input: { ...state.input, memo } }, rejudged)
  return { state: next, results: rejudged.map((entry) => entry.result) }
}

// ── 약 표 행 ──────────────────────────────────────────────

function recheckMed(
  state: CheckState,
  change: ChangeOf<'med'>,
  options: StageAOptions,
): RecheckOutput {
  const current = state.input.meds[change.index]
  if (current === undefined) return unchanged(state)
  const med = applyMedFields(current, change.fields)
  const medResult = checkMedA(med, change.index, options)

  const rejudged = state.sentences
    .filter(
      (sentence) =>
        sentence.evidence.type === 'prescription' && sentence.evidence.medIndex === change.index,
    )
    .map((sentence) => regenerate(sentence, med, state.input.memo, options))

  const meds = state.input.meds.map((row, index) => (index === change.index ? med : row))
  const next = withSentences({ ...state, input: { ...state.input, meds } }, rejudged)
  return {
    state: { ...next, results: upsertResults(next.results, [medResult]) },
    results: [medResult, ...rejudged.map((entry) => entry.result)],
  }
}

/**
 * 고친 필드를 적용한 새 행. 값이 실제로 바뀐 필드만 바꾼 필드로 보고 `manualFields`에 중복 없이 더한다
 * (그 필드만 R4에서 빠진다). `undefined` 값은 고치지 않은 것으로 본다.
 * 시간 칸을 바꾸면 기본 배치가 아니고, 제품명을 바꾸면 성분을 다시 찾도록 `ingredientCode`를 지운다(G12).
 */
function applyMedFields(current: Medication, fields: MedFields): Medication {
  const changed = MED_FIELDS.filter(
    (field) => fields[field] !== undefined && !sameValue(fields[field], current[field]),
  )
  // 바뀌지 않은 필드는 값이 같으므로 undefined가 아닌 필드를 한 번에 덮어써도 된다
  const applied: Medication = { ...current, ...definedFields(fields) }
  const manualFields = [
    ...current.manualFields,
    ...changed.filter((field) => !current.manualFields.includes(field)),
  ]
  const med: Medication = {
    ...applied,
    manualFields,
    confirmed: false,
    ...(changed.includes('slots') ? { slotsDefaulted: false } : {}),
  }
  if (!changed.includes('productName')) return med
  const { ingredientCode: _ingredientCode, ...withoutCode } = med
  return withoutCode
}

type MedFields = ChangeOf<'med'>['fields']

// undefined 값(고치지 않은 필드)을 뺀다. 같은 객체의 키만 거르므로 형식은 그대로다
function definedFields(fields: MedFields): MedFields {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as MedFields
}

// 필드 값 비교(시간 칸 배열은 내용으로 비교한다)
function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * 행 근거 문장을 다시 만들고 다시 판정한다.
 * 정기 약의 복용 문장은 `fillDose('ko', med)`로 다시 만든다(만들 수 없으면 이전 ko를 남기고 행의 Y1이 알린다).
 * 자유 용법 약의 free 문장은 `freeText`로 다시 만들고, 한국어가 바뀌었으면 번역을 지운다(G6).
 * `freeText`가 비었거나 공백뿐이면 한국어를 빈 문자열로 두고 번역을 지운다(forwardFailed + Y5).
 */
function regenerate(
  sentence: Sentence,
  med: Medication,
  memo: string,
  options: StageAOptions,
): { sentence: Sentence; result: CheckResult } {
  if (sentence.kind === 'dose' && !med.irregular) {
    const filled = fillDose('ko', med)
    const ko = filled.ok ? filled.text : sentence.ko
    return rejudge({ ...sentence, ko }, memo, options, false)
  }
  if (sentence.kind === 'free' && med.irregular) {
    // freeText를 비우면 옛 용법·옛 번역문이 남지 않도록 한국어를 비우고 번역을 지운다(forwardFailed)
    if (isBlank(med.freeText)) return rejudge({ ...sentence, ko: '' }, memo, options, true)
    const ko = med.freeText
    return rejudge({ ...sentence, ko }, memo, options, ko !== sentence.ko)
  }
  return rejudge(sentence, memo, options, false)
}

// ── 빼기·되돌리기 ─────────────────────────────────────────

// 뺀 문장은 sentences에 남고 removed로만 제외된다. 체크한 코드의 문장이면 체크도 해제한다(spec §3.1)
function removeSentence(state: CheckState, change: ChangeOf<'remove'>): RecheckOutput {
  const sentence = state.sentences.find((s) => s.id === change.id)
  if (sentence === undefined || state.removed.some((entry) => entry.id === change.id)) {
    return unchanged(state)
  }
  const code = sentence.evidence.type === 'checked' ? sentence.evidence.code : sentence.code
  const { checkedCodes } = state.input
  const uncheck = code !== undefined && checkedCodes.includes(code)
  return {
    state: {
      ...state,
      input: uncheck
        ? { ...state.input, checkedCodes: checkedCodes.filter((c) => c !== code) }
        : state.input,
      removed: [
        ...state.removed,
        uncheck ? { id: change.id, uncheckedCode: code } : { id: change.id },
      ],
    },
    results: [],
  }
}

// uncheckedCode가 있을 때만 checkedCodes에 다시 넣는다(이미 있으면 중복으로 넣지 않는다)
function restoreSentence(state: CheckState, change: ChangeOf<'restore'>): RecheckOutput {
  const entry = state.removed.find((e) => e.id === change.id)
  if (entry === undefined) return unchanged(state)
  const removed = state.removed.filter((e) => e.id !== change.id)
  const code = entry.uncheckedCode
  const { checkedCodes } = state.input
  const restored =
    code === undefined || checkedCodes.includes(code) ? checkedCodes : [...checkedCodes, code]
  return {
    state: { ...state, input: { ...state.input, checkedCodes: restored }, removed },
    results: [],
  }
}
