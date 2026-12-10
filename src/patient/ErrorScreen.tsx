// 책자를 풀 수 없을 때의 오류 화면: 재발급 안내를 5개 언어로 모두 보이고 119·1345 전화 링크를 둔다.
// 뷰가 없으므로 언어 파일을 직접 읽는다. 검증을 통과한 언어 부분만 쓰므로 일부 언어 파일이 깨져도 화면은 나온다
import { HELP_LINES } from '../booklet/helpLines.ts'
import { fixedText } from '../booklet/viewLookup.ts'
import { loadedParts } from '../phrases/load.ts'
import { LANG5, type Lang5 } from '../phrases/schema.ts'

const CALL_IDS = ['119', '1345'] as const

interface Notice {
  readonly lang: Lang5
  readonly text: string
}

function reissueNotices(): readonly Notice[] {
  const { languages } = loadedParts()
  return LANG5.flatMap((lang) => {
    const file = languages[lang]
    const text = file === undefined ? undefined : fixedText(file, 'patient.errorReissue')
    return text === undefined ? [] : [{ lang, text }]
  })
}

// 전화 링크 문구는 번호 자체다(새 fixed 키를 만들지 않는다)
function callLines() {
  return CALL_IDS.flatMap((id) => HELP_LINES.filter((line) => line.id === id))
}

export function ErrorScreen() {
  return (
    <main className="patient-error">
      {reissueNotices().map(({ lang, text }) => (
        <p key={lang} lang={lang} className="patient-error__notice">
          {text}
        </p>
      ))}
      <div className="patient-error__calls">
        {callLines().map((line) => (
          <a key={line.id} className="patient-card" href={`tel:${line.tel}`}>
            {line.tel}
          </a>
        ))}
      </div>
    </main>
  )
}
