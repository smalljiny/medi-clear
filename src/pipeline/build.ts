// 정리 결과·약 표 행·체크한 코드로 근거 유형별 문장과 초기 검사 상태를 만든다(spec §3.3 build.ts, 계획 D9).
// 같은 코드 문장 합치기는 checkStageA가 하므로 여기서는 하지 않는다. 입력은 바꾸지 않는다
import { type CheckState, isBlank } from '../check/state.ts'
import type { BookletInput, Medication, Section, Sentence } from '../domain/index.ts'
import { fillDose, phraseText } from '../phrases/index.ts'
import { educationSection } from './educationSections.ts'
import type { OrganizeResponse, OrganizeSentence } from './organizeContract.ts'

type SentenceStart = Pick<
  Sentence,
  'id' | 'section' | 'evidence' | 'status' | 'reasons' | 'confirmed'
>

// 모든 문장의 공통 부분. 시작 상태는 검사 전(pass·사유 없음)이고 의료진이 아직 확인하지 않았다.
// 문장끼리 reasons 배열을 같이 쓰지 않도록 부를 때마다 새로 만든다
function start(id: string, section: Section, evidence: Sentence['evidence']): SentenceStart {
  return { id, section, evidence, status: 'pass', reasons: [], confirmed: false }
}

// 번역이 필요 없는 문장(검수 문장·용량 문장)
const NO_TRANSLATION = { aiTranslated: false, translateState: 'notNeeded' } as const

// AI 번역 대상 문장. 번역 전에는 forwardFailed이고 run이 번역 결과로 바꾼다(D9)
const NEEDS_TRANSLATION = { aiTranslated: true, translateState: 'forwardFailed' } as const

/** 초기 검사 상태: 정리 결과 → 약 표 행(medIndex 순) → 체크한 코드(checkedCodes 순) */
export function buildState(input: BookletInput, organized: OrganizeResponse): CheckState {
  const sentences: Sentence[] = [
    ...organized.sentences.map(memoSentence),
    ...input.meds.map(medSentence),
    // checkedCodes는 스키마가 중복을 막지 않으므로 처음 나온 코드만 쓴다(같은 c:<code> id가 둘 생기지 않게)
    ...[...new Set(input.checkedCodes)].flatMap((code) => checkedSentence(code) ?? []),
  ]
  return { input, sentences, removed: [], results: [] }
}

// 정리 문장. 코드가 있으면 코드 문장을 쓰고, 그 문장이 없을 때만 AI 한국어를 쓴다
function memoSentence(organized: OrganizeSentence, index: number): Sentence {
  const base = start(`m:${index}`, organized.section, {
    type: 'memo',
    lines: [...organized.lines],
  })
  if (organized.code === null) {
    return { ...base, ko: organized.ko, kind: 'free', ...NEEDS_TRANSLATION }
  }
  const ko = phraseText('ko', organized.code) ?? organized.ko
  return { ...base, ko, kind: 'phrase', code: organized.code, ...NO_TRANSLATION }
}

// 약 표 행 문장. 자유 용법 약의 freeText가 비었으면 빈 ko의 free 문장을 둔다(recheck가 freeText를 비울 때와
// 같은 표현). 문장이 있어야 나중에 freeText를 채웠을 때 recheck가 그 문장을 다시 만든다(spec §3.3).
// 빈 ko는 번역 대상이 아니라 forwardFailed로 남고, 약 행 Y1과 단계 B Y5가 확인을 막는다
function medSentence(med: Medication, medIndex: number): Sentence {
  const base = start(`d:${medIndex}`, 'myMeds', { type: 'prescription', medIndex })
  if (med.irregular) {
    const ko = isBlank(med.freeText) ? '' : med.freeText
    return { ...base, ko, kind: 'free', ...NEEDS_TRANSLATION }
  }
  // 채우기 실패도 문장은 만든다(검사 엔진 Y1·DATA가 판정한다)
  const filled = fillDose('ko', med)
  return { ...base, ko: filled.ok ? filled.text : '', kind: 'dose', ...NO_TRANSLATION }
}

// 체크한 코드의 검수 문장. 목록 밖 코드는 문장을 만들지 않는다
function checkedSentence(code: string): Sentence | undefined {
  const section = educationSection(code)
  if (section === undefined) return undefined
  return {
    ...start(`c:${code}`, section, { type: 'checked', code }),
    ko: phraseText('ko', code) ?? '',
    kind: 'phrase',
    code,
    ...NO_TRANSLATION,
  }
}
