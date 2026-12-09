// 언어별 글꼴 확인용 예문(ko·zh·vi·th). vi 예문은 소스에 NFC로 저장한다(테스트가 렌더 결과를 NFC 기대값과 그대로 비교해 지킨다)
const SAMPLES = [
  { lang: 'ko', text: '하루 3번 식후에 드세요' },
  { lang: 'zh', text: '每日三次，饭后服用' },
  { lang: 'vi', text: 'Mỗi lần 1 viên, ngày 3 lần. Giữ thuốc nơi khô ráo — ữ ặ ỗ ẫ' },
  { lang: 'th', text: 'วันละ 3 ครั้ง หลังอาหาร' },
] as const

export function SampleText() {
  return (
    <section>
      {SAMPLES.map(({ lang, text }) => (
        <p key={lang} lang={lang}>
          {text}
        </p>
      ))}
    </section>
  )
}
