// 확인을 마친 예시 검사 상태 픽스처 도우미. 브라우저(인쇄 하네스)와 Node 양쪽에서 쓰므로
// 파일 시스템 모듈을 import하지 않는다(상태 로드는 호출자가 한다)
import { type CheckState, checkStageA, checkStageB } from '../../src/check/index.ts'
import type { BookletInput } from '../../src/domain/index.ts'
// 단계 B 대상 판정(번역이 필요한 free 문장). 파이프라인과 같은 판정식을 쓴다
import { needsTranslation } from '../../src/pipeline/translateRules.ts'

/** withInput 패치: 환자 이름과 다음 진료만 바꾼다 */
export type InputPatch = Partial<Pick<BookletInput, 'patientName' | 'nextVisit'>>

/**
 * 단계 A로 전체를 판정한 뒤 단계 A 뒤 남은 번역 필요 free 문장(removed 포함)에 문장 순서대로
 * 단계 B를 돌리고(runAll과 같은 순서), 모든 문장과 약 표 행을 확인한 새 상태를 돌려준다.
 * 입력을 바꾸지 않는다.
 */
export function confirmAll(state: CheckState): CheckState {
  const stageA = checkStageA(state).state
  const judged = stageA.sentences
    .filter(needsTranslation)
    .reduce((acc, sentence) => checkStageB(acc, sentence.id).state, stageA)
  return {
    ...judged,
    input: {
      ...judged.input,
      meds: judged.input.meds.map((med) => ({ ...med, confirmed: true })),
    },
    sentences: judged.sentences.map((sentence) => ({ ...sentence, confirmed: true })),
  }
}

/** input의 patientName·nextVisit만 바꾼 새 상태. 패치에 없는 필드와 그 밖의 키는 그대로 둔다 */
export function withInput(state: CheckState, patch: InputPatch): CheckState {
  const picked: InputPatch = {
    ...(Object.hasOwn(patch, 'patientName') ? { patientName: patch.patientName } : {}),
    ...(Object.hasOwn(patch, 'nextVisit') ? { nextVisit: patch.nextVisit } : {}),
  }
  return { ...state, input: { ...state.input, ...picked } }
}
