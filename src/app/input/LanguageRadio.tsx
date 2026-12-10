import { useId, useMemo } from 'react'
import { type Lang, LangSchema } from '../../domain/index.ts'
import {
  type LoadPhrasesResult,
  type PhraseDataIssue,
  loadPhrases as realLoadPhrases,
} from '../../phrases/index.ts'
import { strings } from '../strings.ko.ts'

interface LanguageRadioProps {
  readonly value: Lang | null
  readonly onChange: (lang: Lang) => void
  /** 테스트에서 바꿔 끼우는 문장 데이터 로더(기본값은 실제 로더) */
  readonly loadPhrases?: () => LoadPhrasesResult
}

const LANGS: readonly Lang[] = LangSchema.options

// 고른 언어나 한국어 원문 파일의 오류만 고른다(성분명 사전·다른 언어 오류는 이 자리에서 보이지 않는다)
function issuesFor(result: LoadPhrasesResult, lang: Lang | null): readonly PhraseDataIssue[] {
  if (lang === null || result.ok) return []
  return result.errors.filter((issue) => issue.lang === lang || issue.lang === 'ko')
}

function noticeText(issue: PhraseDataIssue): string {
  const { phraseMissing, phraseMissingAction } = strings.inputControls
  return `${issue.lang} ${phraseMissing}: ${issue.path} — ${phraseMissingAction}`
}

/** 안내책자 언어 라디오 그룹. 문장 틀 오류는 알리기만 하고 고르기를 막지 않는다 */
export function LanguageRadio({
  value,
  onChange,
  loadPhrases = realLoadPhrases,
}: LanguageRadioProps) {
  const name = useId()
  const result = useMemo(() => loadPhrases(), [loadPhrases])
  const issues = issuesFor(result, value)

  return (
    <fieldset className="language-radio">
      <legend>{strings.inputControls.languageLegend}</legend>
      {LANGS.map((lang) => (
        <label key={lang} className="language-radio__option">
          <input
            type="radio"
            name={name}
            value={lang}
            checked={value === lang}
            onChange={() => onChange(lang)}
          />
          {strings.inputControls.languages[lang]}
        </label>
      ))}
      {issues.length > 0 && (
        <ul className="language-radio__issues" role="alert">
          {issues.map((issue) => (
            <li key={`${issue.lang}:${issue.path}`}>{noticeText(issue)}</li>
          ))}
        </ul>
      )}
    </fieldset>
  )
}
