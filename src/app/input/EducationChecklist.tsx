import { useEffect, useId, useMemo } from 'react'
import educationKeywords from '../../data/education-keywords.ko.json'
import type { Medication } from '../../domain/index.ts'
import { phraseText } from '../../phrases/index.ts'
import { strings } from '../strings.ko.ts'
import { EDUCATION_CODE_ORDER, EDUCATION_GROUPS } from './educationGroups.ts'
import { applyRecommendations, recommendCodes } from './recommend.ts'

type Keywords = Readonly<Record<string, readonly string[]>>

interface EducationChecklistProps {
  readonly memo: string
  readonly meds: readonly Pick<Medication, 'freeText'>[]
  readonly checkedCodes: readonly string[]
  /** 추천 코드를 의료진이 해제한 기록. 이 코드는 다시 추천해 체크하지 않는다 */
  readonly dismissedCodes: readonly string[]
  /** 받은 목록을 그대로 checkedCodes로 돌려줘야 한다. 거르면 추천 반영이 렌더마다 되풀이된다 */
  readonly onChange: (codes: readonly string[]) => void
  readonly onDismiss: (code: string) => void
  readonly keywords?: Keywords
}

function sameCodes(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((code) => b.includes(code))
}

function inOrder(codes: readonly string[]): string[] {
  return EDUCATION_CODE_ORDER.filter((code) => codes.includes(code))
}

/** 교육 코드 15개를 네 묶음으로 보이고, 메모·처방 글자에서 추천한 코드를 체크한다 */
export function EducationChecklist({
  memo,
  meds,
  checkedCodes,
  dismissedCodes,
  onChange,
  onDismiss,
  keywords = educationKeywords,
}: EducationChecklistProps) {
  const idPrefix = useId()
  const recommended = useMemo(() => recommendCodes(memo, meds, keywords), [memo, meds, keywords])

  // 추천을 체크에 반영한다. 결과가 같으면 부르지 않아 렌더가 되풀이되지 않는다
  useEffect(() => {
    const next = applyRecommendations(checkedCodes, recommended, dismissedCodes)
    if (!sameCodes(next, checkedCodes)) onChange(inOrder(next))
  }, [checkedCodes, recommended, dismissedCodes, onChange])

  const toggle = (code: string, checked: boolean) => {
    if (checked) {
      onChange(inOrder([...checkedCodes, code]))
      return
    }
    // 해제 기록을 먼저 남겨, 체크 변경 뒤의 추천 반영이 다시 체크하지 않게 한다
    if (recommended.includes(code)) onDismiss(code)
    onChange(checkedCodes.filter((checkedCode) => checkedCode !== code))
  }

  return (
    <div className="education-checklist">
      {EDUCATION_GROUPS.map((group) => (
        <fieldset key={group.id} className="education-checklist__group">
          <legend>{strings.inputControls.educationGroups[group.id]}</legend>
          {group.codes.map((code) => {
            const isRecommended = recommended.includes(code)
            const markId = `${idPrefix}-${code}`
            // 체크박스 이름은 교육 문장만 되도록 "추천" 표시는 label 밖에 두고 설명으로 잇는다
            return (
              <div key={code} className="education-checklist__item">
                <label>
                  <input
                    type="checkbox"
                    value={code}
                    checked={checkedCodes.includes(code)}
                    aria-describedby={isRecommended ? markId : undefined}
                    onChange={(event) => toggle(code, event.currentTarget.checked)}
                  />
                  {phraseText('ko', code) ?? code}
                </label>
                {isRecommended && (
                  <span id={markId} className="education-checklist__recommended">
                    {strings.inputControls.recommended}
                  </span>
                )}
              </div>
            )
          })}
        </fieldset>
      ))}
    </div>
  )
}
