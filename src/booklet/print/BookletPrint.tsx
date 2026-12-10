// A4 인쇄 책자: 뷰 하나를 장 10개로 그린다(spec §3.2). 인쇄 규칙은 booklet.css에 있다.
// 책자 문구는 뷰(언어 파일 fixed·departments에서 채운 값)에서만 가져온다. 119는 번호라 문구가 아니다
import './booklet.css'
import type { BookletView, ChapterId, CoverChapter } from '../viewTypes.ts'
import { ChapterBody } from './chapterBodies.tsx'
import { chapterHasAi } from './sentences.tsx'

export interface BookletPrintProps {
  readonly view: BookletView
  /** 표지에만 한 번 적는 환자 이름(없으면 적지 않는다) */
  readonly patientName?: string
  /** 표지 QR 코드 SVG 문자열(우리 코드가 qrcode 라이브러리로 만든 값) */
  readonly qrSvg?: string
  /** 화면 미리보기에서 보여 줄 장. 주면 나머지 장은 화면에서만 숨긴다(인쇄에는 모두 나온다) */
  readonly currentChapter?: ChapterId
}

export function BookletPrint({ view, patientName, qrSvg, currentChapter }: BookletPrintProps) {
  const wardPhone = view.chapters.find((c): c is CoverChapter => c.id === 'cover')?.wardPhone
  return (
    <article className="booklet" lang={view.lang}>
      {view.chapters.map((chapter) => (
        <section
          key={chapter.id}
          className="booklet-chapter"
          data-chapter={chapter.id}
          data-screen-hidden={
            currentChapter !== undefined && currentChapter !== chapter.id ? '' : undefined
          }
        >
          <header className="booklet-chapter-head">
            <span className="booklet-lang-name">{view.labels.langName}</span>
            <h2 className="booklet-chapter-title">{chapter.title}</h2>
          </header>
          {chapter.id === 'cover' ? (
            <Cover
              chapter={chapter}
              scanQrLabel={view.labels.scanQr}
              patientName={patientName}
              qrSvg={qrSvg}
            />
          ) : (
            <ChapterBody chapter={chapter} aiBadge={view.labels.aiBadge} />
          )}
          {chapterHasAi(chapter) ? (
            <p className="booklet-ai-note" data-ai-note="">
              {view.labels.aiNote}
            </p>
          ) : null}
        </section>
      ))}
      <footer className="booklet-footer" data-booklet-footer="">
        <span className="booklet-footer-disclaimer">{view.labels.disclaimer}</span>
        <span className="booklet-footer-phones">
          <span className="booklet-footer-119">119</span>
          {wardPhone === undefined ? null : (
            <span className="booklet-footer-ward">{wardPhone}</span>
          )}
        </span>
      </footer>
    </article>
  )
}

function Cover({
  chapter,
  scanQrLabel,
  patientName,
  qrSvg,
}: {
  readonly chapter: CoverChapter
  readonly scanQrLabel: string
  readonly patientName: string | undefined
  readonly qrSvg: string | undefined
}) {
  return (
    <div className="booklet-cover">
      {patientName === undefined ? null : (
        <p className="booklet-patient-name" data-patient-name="">
          {patientName}
        </p>
      )}
      <p className="booklet-cover-date">{chapter.dischargeDate}</p>
      <p className="booklet-cover-ward">{chapter.wardPhone}</p>
      {qrSvg === undefined ? (
        <div className="booklet-qr booklet-qr-placeholder" data-qr-placeholder="" />
      ) : (
        <figure className="booklet-qr">
          {/* qrSvg를 img의 data URI로 넣는다. img 안의 SVG는 스크립트가 실행되지 않아 문자열을 HTML로 해석하지 않는다 */}
          <img
            className="booklet-qr-image"
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`}
            alt=""
            data-qr-image=""
          />
          <figcaption className="booklet-qr-caption">{scanQrLabel}</figcaption>
        </figure>
      )}
    </div>
  )
}
