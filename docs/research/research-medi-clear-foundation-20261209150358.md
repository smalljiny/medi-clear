# medi-clear-foundation 기반 데이터·글꼴: Research Report
*Generated: 2026-12-09 | Sources: 14 | Adapters: [adapter-exa, adapter-firecrawl] | Failed: []*

## Executive Summary
IBM Plex Sans는 라틴 확장과 베트남어 글리프를 지원하고, 한국어·태국어는 별도 패밀리(Plex Sans KR·Thai)로 제공된다. 모두 OFL-1.1 라이선스이며 `@fontsource` npm 패키지로 자체 호스팅할 수 있다 ([Fontsource](https://fontsource.org/fonts/ibm-plex-sans/about), [npm @fontsource/ibm-plex-sans-kr](https://www.npmjs.com/package/@fontsource/ibm-plex-sans-kr)). 복약 안내 문장은 아침·점심·저녁·취침 4칸으로 시간을 고정한 Universal Medication Schedule(UMS) 방식의 표준 문장이 이해도를 높인다. 이 문장은 중국어·한국어·러시아어·스페인어·베트남어 번역본이 검증된 상태로 공개되어 있다 ([AHRQ](https://www.ahrq.gov/health-literacy/improve/pharmacy/instructions.html), [JGIM 2012](https://pmc.ncbi.nlm.nih.gov/articles/PMC3509294/)). 태국어 검증 번역본은 찾지 못했다. 정적 번역 데이터는 언어 간 키 집합 일치, 자리 표시자 이름 일치, 빈 문자열, 중복 키를 빌드나 테스트에서 검사하는 방식이 일반적이다 ([@otenos/i18n-catalog-lint](https://www.npmjs.com/package/@otenos/i18n-catalog-lint), [Puzzle UI](https://puzzle-ui.com/docs/multilingual/catalogs)).

## 1. 글꼴: IBM Plex 다국어 지원과 자체 호스팅
- IBM Plex Sans의 문자 세트에는 Latin, Latin Extended, Cyrillic, Greek, **Vietnamese**가 들어 있다 ([FontArray](https://www.fontarray.com/font/google-ibm-plex-sans), [Typeface Files](https://typefacefiles.online/typeface/ibm-plex-sans/), [Fontsource](https://fontsource.org/fonts/ibm-plex-sans/about)). Fontsource는 530개 언어를 지원한다고 표시하고, 지원 목록에 "Vietnamese Tiếng Việt"를 올려 두었다.
- 한국어·태국어는 `@fontsource/ibm-plex-sans-kr`·`@fontsource/ibm-plex-sans-thai`(v5.3.x, OFL-1.1)로 제공된다 ([npm KR](https://www.npmjs.com/package/@fontsource/ibm-plex-sans-kr), [npm Thai](https://www.npmjs.com/package/@fontsource/ibm-plex-sans-thai)). KR 패키지는 굵기 하나당 CSS만 약 58KB여서(유니코드 범위로 나눈 다수의 woff2를 가리킴) 필요한 굵기(400·600)만 불러와야 한다 ([jsDelivr](https://cdn.jsdelivr.net/npm/@fontsource/ibm-plex-sans-kr/)).
- IBM 공식 문서는 Plex가 확장 라틴판으로 100개 이상 언어를 지원한다고 밝힌다 ([IBM Design Language](https://www.ibm.com/design/language/typography/typeface/)). 중국어 간체 패밀리는 이번 검색에서 찾지 못했다 → Noto Sans SC 보충이 필요하다(미검증 부재).

## 2. 복약 안내 문장 틀의 선례
- AHRQ의 표준 복약 지시문은 UMS(아침·점심·저녁·취침)를 따른다. 계산이 필요한 모호한 지시보다 명시적인 지시가 더 잘 이해된다는 연구에 근거한다 ([AHRQ](https://www.ahrq.gov/health-literacy/improve/pharmacy/instructions.html)).
- ConcordantRx 무작위 실험(LEP 성인 202명, 5개 언어)에서 표준 다국어 지시문은 일반 번역 지시문보다 이해도(IRR 1.25)와 복용 정확도(IRR 1.19)가 높았고, 하루 복용 횟수를 줄이는 정리 효과도 컸다 ([JGIM 2012](https://pmc.ncbi.nlm.nih.gov/articles/PMC3509294/), [NCFH](http://lib.ncfh.org/pdfs/2k12/9386.pdf)).
- 캘리포니아 약사회는 16 CCR §1707.5에 따라 위 표준 지시문의 번역본(중국어·한국어·러시아어·스페인어·베트남어 등)을 PDF로 공개한다. 약사는 번역의 적합성을 직접 확인할 책임이 있다 ([CA Board of Pharmacy](https://www.pharmacy.ca.gov/publications/translations.shtml), [Chinese PDF](https://www.pharmacy.ca.gov/publications/translations_chinese.pdf)).
- 상용 서비스(FDB Meducation, RxTran)도 사람이 번역한 표준 지시문을 30개 안팎 언어로 제공한다 ([FDB](https://www.fdbhealth.com/applications/prescription-translation), [RxTran](https://www.rxtran.com/services/patient-instruction-sig-translation/)). 공개 데이터는 아니다.

## 3. 정적 다국어 데이터 검증
- 언어 간 카탈로그를 서로 대조하는 린트가 잡는 대표 오류는 다음과 같다: 키 누락(화면에 키 이름이 그대로 보임), **자리 표시자 이름 변경**(`{count}` → `{n}`이 글자 그대로 보임), 빈 문자열, 중복 키(뒤의 값이 조용히 이김) ([@otenos/i18n-catalog-lint](https://www.npmjs.com/package/@otenos/i18n-catalog-lint)).
- 타입 안전 카탈로그 도구들은 기준 언어 대비 키 일치를 빌드 전에 강제하고 타입을 생성한다 ([Voltro](https://docs.voltro.dev/docs/i18n/catalogs), [Puzzle UI](https://puzzle-ui.com/docs/multilingual/catalogs), [loclizr](https://yasinmiran.github.io/loclizr/)).
- Zod는 런타임 스키마 검증과 타입 추론을 함께 제공한다 ([Zod docs](https://v3.zod.dev/)). 키·자리 표시자 대조는 Zod 스키마만으로는 표현하기 어렵다. 그래서 스키마 검증과 카탈로그 대조 테스트를 함께 두는 구성이 흔하다(여러 도구의 공통 패턴. 단일 출처로 확인된 권고는 아님).

## Key Takeaways
- 글꼴 체인은 IBM Plex Sans(en·vi) → Plex Sans KR(ko) → Plex Sans Thai(th) → Noto Sans SC(zh)로 하고, `@fontsource` 패키지로 굵기 400·600만 불러온다. 베트남어 성조 조합(예: ệ, ữ)은 예시 세트 렌더링으로 한 번 확인한다.
- 복용 문장 틀은 UMS 4칸(아침·점심·저녁·취침)을 그대로 쓰고, 표준 지시문(AHRQ/ConcordantRx)의 구조를 참고한다. 중국어·베트남어는 공개 검증 번역을 대조 자료로 쓸 수 있지만, 태국어는 근거가 없어 원어민 검수가 필요하다.
- 정적 데이터 테스트에 키 집합 일치, 자리 표시자 집합 일치, 빈 값 0, 중복 키 0을 넣는다. JSON 중복 키는 `JSON.parse`가 잡지 못하므로 별도 검사가 필요하다.

## Sources
1. [Fontsource — IBM Plex Sans](https://fontsource.org/fonts/ibm-plex-sans/about) — 530개 언어, 베트남어 포함, OFL
2. [FontArray — IBM Plex Sans](https://www.fontarray.com/font/google-ibm-plex-sans) — 베트남어 문자 세트
3. [Typeface Files — IBM Plex Sans](https://typefacefiles.online/typeface/ibm-plex-sans/) — Vietnamese 하위 세트
4. [IBM Design Language — Typeface](https://www.ibm.com/design/language/typography/typeface/) — 100개 이상 언어
5. [npm @fontsource/ibm-plex-sans-kr](https://www.npmjs.com/package/@fontsource/ibm-plex-sans-kr) — v5.3.1, OFL
6. [npm @fontsource/ibm-plex-sans-thai](https://www.npmjs.com/package/@fontsource/ibm-plex-sans-thai) — v5.3.1, OFL
7. [jsDelivr @fontsource/ibm-plex-sans-kr](https://cdn.jsdelivr.net/npm/@fontsource/ibm-plex-sans-kr/) — 굵기별 CSS 크기
8. [AHRQ — Explicit and Standardized Prescription Medicine Instructions](https://www.ahrq.gov/health-literacy/improve/pharmacy/instructions.html) — UMS 표준 지시문, 5개 언어
9. [Bailey et al., JGIM 2012](https://pmc.ncbi.nlm.nih.gov/articles/PMC3509294/) — ConcordantRx 무작위 실험
10. [NCFH — Developing Multilingual Prescription Instructions](http://lib.ncfh.org/pdfs/2k12/9386.pdf) — 번역 개발 과정
11. [California Board of Pharmacy — Translations](https://www.pharmacy.ca.gov/publications/translations.shtml) — §1707.5 번역 공개
12. [FDB Meducation](https://www.fdbhealth.com/applications/prescription-translation) — 상용 다국어 지시문
13. [@otenos/i18n-catalog-lint](https://www.npmjs.com/package/@otenos/i18n-catalog-lint) — 카탈로그 대조 오류 유형
14. [Puzzle UI — Catalog validation](https://puzzle-ui.com/docs/multilingual/catalogs) — 언어 일치 검사와 타입 생성

## Methodology
Searched 6 queries. Adapters used: adapter-exa, adapter-firecrawl. Adapters failed: none.
Sub-questions investigated: (1) IBM Plex 베트남어·한국어·태국어 지원과 자체 호스팅, (2) 다국어 복약 안내 표준 문장 선례, (3) 정적 i18n 데이터 검증 패턴. Sources analyzed: 14 (deep-read 5).
