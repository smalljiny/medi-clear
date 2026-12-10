# medi-clear-output-patient Spec

**Status**: Draft
**Date**: 2026-12-09
**Author**: @smalljiny

> **Scope**: PRD FR-11~18(A4 책자·기록표·질문 쪽·응급 카드·QR·환자 QR 화면)과 의료진 출력 화면 C(staff-ui에서 옮김). 확인을 마친 상태에서 책자 페이로드를 만들고, 그 페이로드 하나로 A4 인쇄 책자와 휴대폰 환자 화면을 그린다. 질문 번역 API, 환자 화면 오프라인 다시 열기를 포함한다. 원본 스펙 `docs/_local/backlog-split/medi-clear/spec.md`(이하 "원본 스펙") §3.2·§3.5·§3.6 C·D·E를 구체화한다. GitHub 이슈 #6.

## 1. Overview

### 1.1 Background
PRD 6장 시안 C(외국인용 A4 책자)·D(환자 QR 화면)와 FR-11~18을 구현한다. 의료진 확인 화면(#5)이 출력 잠금을 풀면 [인쇄 · QR 만들기]로 출력 화면 C에 온다. 출력 화면 C는 A4 미리보기와 QR을 #6이 만들기 때문에 staff-ui에서 이 토픽으로 옮겼다(이슈 #5·#6 본문 반영).

### 1.2 Purpose
- 책자 페이로드: 확인을 마친 상태를 담는 하나의 자료(`BookletPayload`)와 QR 주소 압축·풀기
- 책자 뷰: 페이로드 → 장 목록(문장·약 시간표·고정 문구가 채워진 상태). A4와 환자 화면이 함께 쓴다
- A4 인쇄 책자, 의료진 출력 화면 C(미리보기·QR 패널·[인쇄])
- 환자 화면 `/p/`(6개 메뉴), 질문 번역 API `api/question.ts`, 오프라인 다시 열기

### 1.3 Coupling Rationale
A4 책자와 환자 화면은 같은 페이로드를 같은 뷰 함수로 그려야 원본 스펙 §3.2의 "종이와 QR 화면은 같은 내용"이 구조로 지켜진다. 페이로드 → 뷰 → (A4·출력 화면 C, 환자 화면)이 한 의존 사슬이라, 페이로드나 뷰만 병합하면 쓰는 곳이 없고 화면만 병합하면 그릴 자료가 없다.

## 2. Goals

| ID | 목표 | 검증 기준 |
|----|------|-----------|
| O1 | 페이로드·QR (FR-13) | 예시 10건 각각 `toPayload` → `encodeQr` → `decodePayload` 결과가 원래 페이로드와 같다. 페이로드 JSON과 압축 문자열 어디에도 환자 이름(`patientName`)이 없다. `phrase` 문장은 코드만 담는다. 약 8개 → `{ ok: false, reason: "tooManyMeds" }`, 전체 URL 2,332바이트 이상 → `"tooLong"`. 깨진 문자열·스키마 위반·버전 불일치 → `decodePayload`가 오류 결과를 돌려준다(단위 테스트) |
| O2 | A4 책자 (FR-11·12) | 3쪽 이상인 예시를 Playwright `page.pdf({ format: "A4" })`로 출력하고 `pdfjs-dist`로 쪽마다 글자를 뽑아: 모든 쪽에 고지문·`119`·병동 전화가 있다. 장 제목 순서가 §3.2 순서와 같다. `aiTranslated` 문장마다 AI 표시가 있다. 질문 쪽·응급 카드에 한국어 글자가 있다. 환자 이름은 첫 쪽에만 있다(이름을 넣은 예시) |
| O3 | 의료진 출력 화면 C | 잠금이 풀린 상태에서만 미리보기·QR이 보이고, 잠금 상태로 들어오면 남은 조건과 [확인으로 돌아가기]만 보인다. 장 넘김(버튼·PageUp/PageDown)이 동작한다. QR을 만들 수 없는 두 경우에 이유별 안내가 보인다. [인쇄]가 `document.fonts.ready` 뒤 `window.print`를 부른다. 모든 조작이 키보드로 된다(여기까지 `CheckState` fixture 컴포넌트 테스트). 입력부터 출력 화면 C까지의 전체 흐름 e2e와 axe 위반 0은 §4 "staff-ui와 병렬" 규칙대로 나중에 머지하는 토픽에서 확인한다 |
| O4 | 환자 화면 (FR-14·16·17·18) | 4개 언어 × 홈과 6개 메뉴 화면 각각 360px 폭에서 `scrollWidth ≤ 360`, 버튼 높이 48px 이상. "이럴 땐?"은 페이로드 `callIf` 문장만 보인다(개수 일치). `tel:` 링크 `119`·병동 전화·`1345`·`1577-1366`. [캘린더에 추가]가 `.ics`를 내려받고 `DTSTART`가 입력한 날짜·시간과 같다. 복용 체크가 새로고침 뒤에도 남는다. 깨진 주소는 오류 화면(e2e) |
| O5 | 질문 만들기 (FR-15) | `api/question.ts`가 요청 `{ lang, text }`(1~500자)·응답 `{ ko }`를 Zod로 검증한다(단위 테스트, OpenAI는 mock). 화면: 추천 질문 3개, 한국어 결과를 크게 + "AI 번역" 표시, 휴대폰에만 저장, 실패·오프라인이면 입력 유지 + "인터넷 연결 후 다시 시도" + 1345 버튼(mock e2e) |
| O6 | 오프라인 다시 열기 | Playwright에서 `/p/#<payload>`를 한 번 열고 Service Worker 준비 후 오프라인으로 바꿔 새로고침해도 홈·다시 보기·응급 카드가 보이고, 질문 만들기는 오프라인 안내를 보인다(e2e, 프로덕션 빌드) |

## 3. Architecture

### 3.1 페이로드 (`src/booklet/payload.ts`)
- `BookletPayload`(Zod, 타입은 `z.infer`):
  - `v: 1`, `lang: "en"|"zh"|"vi"|"th"`, `dischargeDate`(YYYY-MM-DD), `wardPhone`, `nextVisit?: { date, time?, deptCode? }`
  - `sections: { section, items: ({ k: "p", code } | { k: "f", text, ai: boolean })[] }[]` — `section`은 `Sentence.section` 값. 이럴 땐 연락 문장은 `section: "callIf"`로 여기에 둔다(따로 복사하지 않는다)
  - `meds: ({ id: { atc } | { name }, irregular: false, dose, unitCode, frequency, slots, days } | { id: { atc } | { name }, irregular: true, text?: string, ai?: boolean })[]` — 약 식별자는 모든 약에 넣는다(원본 §3.5, 변경표 C-11). `irregular` 약의 `text`는 자유 용법 번역문
  - `emergency: { procedures?: string, allergies?: string }`(한국어)
- `toPayload(state): BookletPayload`: 빼지 않은 문장만 항목(section) 순서·문장 순서대로 넣는다. `phrase` → 코드, `free` → `translated`와 `aiTranslated`. 약 표에서 나온 문장(`evidence.type === "prescription"`)은 `sections`에 넣지 않는다.
  - `kind: "dose"` 문장: 환자 쪽에서 `meds`와 `fillDose`로 같은 문장을 다시 만든다.
  - 자유 용법 약의 `free` 문장(pipeline §3.3, `section: "myMeds"`): 번역문과 `aiTranslated`를 `meds[medIndex]`의 `text`·`ai`에만 담는다. 이 문장을 [빼기]했으면 `text`·`ai`를 두지 않고, 책자·환자 화면은 그 약을 이름만 보인다(약 행 자체는 약 표에 남아 있으므로 빼지 않는다).
  - 정상 약(`irregular: false`)인데 `dose`·`unitCode`·`frequency`·`days` 중 빠진 값이 있으면(노랑 Y1을 확인만 하고 넘긴 경우) `irregular: true`, `text` 없이 넣어 책자·환자 화면이 이름만 보이게 한다(복용 시간표·체크 칸 없음, 변경표 C-18).
  - `patientName`은 넣지 않는다. 스키마는 최상위·안쪽 객체가 `strictObject`라 모르는 키를 거부하고, 선택 키(`nextVisit`, `emergency.procedures`·`allergies`)는 값이 없으면 키 자체를 두지 않는다.
  - 번역문이 없거나 공백뿐인 `free` 문장(Y5를 확인만 하고 넘긴 경우)과 `code` 없는 `phrase` 문장은 넣지 않는다. 문장이 하나도 없는 항목(section)은 `sections`에 두지 않는다.
  - `slots`가 빈 정상 약은 정상 약 그대로 넣는다. 뷰가 복용 문장을 만들지 못해 이름만 보인다(기록표 줄 수에는 그 약의 `days`가 들어간다).
- 함수 인자는 check-engine 상태 하나다: `toPayload(state)`가 `state.input`을 쓴다(입력을 따로 받지 않는다).
- `encodeQr(payload, origin)`(async, `Promise`): 약이 7개를 넘으면 `{ ok: false, reason: "tooManyMeds" }`. JSON → lz-string `compressToEncodedURIComponent` → `${origin}/p/#${s}`. URL의 UTF-8 바이트가 2,331을 넘으면 `"tooLong"`, `qrcode`(레벨 M)가 오류를 내면 `"qrError"`. 성공이면 `{ ok: true, url, svg }`.
- `decodePayload(hash)`: `{ ok: true, payload } | { ok: false, reason: "decompress"|"json"|"schema"|"version" }`. 앞의 `#`은 있어도 없어도 된다. 해시가 2,331자를 넘으면 풀기 전에 `"decompress"`로 거절한다(위조 링크의 거대한 해시로 탭이 멈추지 않게). `v`는 스키마 검사보다 먼저 본다(`v`가 있고 1이 아니면 `"version"`).
- 해시 풀기는 `src/booklet/qrDecode.ts`에 따로 둔다. 환자 진입점은 이 파일만 import해 QR 인코더(`qrcode`)가 환자 번들에 들어가지 않는다. `qr.ts`는 `decodePayload`를 다시 내보낸다.

### 3.2 책자 뷰 (`src/booklet/view.ts`)
- `buildView(payload, phrases, helpLines?): { ok: true, view } | { ok: false, missing: string[] }` — 순수 함수(`helpLines`는 테스트 주입용, 기본값은 `help-lines.json`). 뷰 타입은 `src/booklet/viewTypes.ts`. 장 순서: 표지 → 내 약 → 내 병 → 해야 할 것·안 되는 것 → 이럴 땐 연락 → 다음 진료 → 기록표 → 도움 전화 → 질문 쪽 → 응급 카드(원본 §3.6 D).
- 문장: `p` → `phraseText(lang, code)`, `f` → 그대로(+ AI 표시). 사전에 없는 코드가 있으면 `{ ok: false, missing }`(데이터 버전 차이) — 출력 화면은 잠금 단계에서 이미 막혔으므로 환자 화면에서만 생기며 오류 화면으로 간다. `missing`에는 교육·성분·단위·시점·식사 코드 외에 책자 언어 `fixed.<경로>`와 ko 병기용 `ko:fixed.<경로>`도 들어간다. 과 이름(`departments[deptCode]`)이 없으면 누락으로 보지 않고 과 이름만 뺀다.
- 약: 이름은 `lookupIngredient` 결과의 `innZh`(zh)·`inn`(그 밖), 미등재는 제품명. 4칸 시간표(아침·점심·저녁·자기 전, 칸마다 식사 조건), 복용 문장은 `fillDose`. `irregular` 약은 시간표 없이 이름 + 자유 용법 문장.
- 응급 카드 약: `lookupIngredient`의 `ko`, 미등재는 제품명.
- 기록표 줄: 퇴원일부터 `max(페이로드 정상 약 days)`일(약이 없거나 `days`가 없으면 7), 최소 7·최대 14줄 [가정](변경표 A-17). 열: 날짜·체온·통증(0~10)·복용(아침·점심·저녁·자기 전).
- 도움 전화: `src/data/help-lines.json`(`[{ id: "1345"|"danuri"|"119", tel, hoursKey }]`), 이름·운영 시간 문구는 언어 파일 `fixed`.

### 3.3 A4 인쇄 (`src/booklet/print/`)
- `BookletPrint({ view, patientName?, qrSvg?, currentChapter? })`. `currentChapter`를 주면 다른 장에 `data-screen-hidden`을 붙여 화면에서만 숨긴다(출력 화면 C 장 미리보기, 인쇄는 모든 장). QR SVG는 `data:image/svg+xml` URL의 `<img>`로 넣는다(innerHTML 없음). 인쇄 CSS:
  - `@page { size: A4; margin: 15mm 15mm 30mm }`. 바닥글(고지문 "의료진이 확인함 · 상담을 대신하지 않음"의 책자 언어 문장, `119`, 병동 전화)은 `position: fixed; bottom: 0` — 크롬은 고정 상자를 모든 쪽에 반복한다(리서치).
  - 장마다 `break-before: page`(표지 제외), 문장·약·표 줄은 `break-inside: avoid`. 기록표는 `<thead>`(`display: table-header-group`)로 쪽마다 머리글 반복.
- 장 머리 맨 위에 책자 언어 이름을 크게(FR-11). 표지: 제목, 환자 이름(있을 때만), 퇴원일, 병동 전화, QR(`qrSvg`가 있으면 + "휴대폰으로 스캔" 문구, 없으면 빈 자리).
- 아이콘: 교육 15개 코드마다 SVG 아이콘(`src/booklet/icons/`)을 두고, 그 코드 문장이 어느 장에 있든(pipeline §3.3 매핑상 `myMeds`·`dont`·`callIf` 등) 같은 아이콘을 붙인다. 해야 할 것·안 되는 것 장의 자유 문장은 ✓(해야 할 것)·✕(안 되는 것) 기본 아이콘.
- AI 번역 문장 옆 "AI" 배지와, 그런 문장이 있는 장 아래 설명 한 줄(`fixed.aiNote`).
- 도움 전화 장: 줄마다 이름·번호·운영 시간을 칸마다 블록으로 나눈다(이름 문구에 번호가 이미 들어 있어 한 줄로 이으면 숫자가 붙어 읽힌다).
- 질문 쪽: 추천 질문 3개를 책자 언어 + 한국어로, 아래 적을 빈 줄 6개. 응급 카드: 한국어 본문(수술·시술, 약, 알레르기, 병동 전화) + 항목 이름은 책자 언어 병기.
- 글꼴: foundation 토큰 글꼴 순서, `@fontsource`(IBM Plex Sans·KR·Thai, Noto Sans SC) 자체 호스팅.

### 3.4 의료진 출력 화면 C (`src/output/OutputScreen.tsx`)
- 독립 컴포넌트로 만든다. props: `{ state: CheckState, onBack: () => void }`(check-engine `src/check/state.ts`, 입력은 `state.input`). staff-ui(#5)와 병렬로 진행하므로 앱 연결은 §4 "staff-ui와 병렬" 규칙을 따른다: staff-ui가 먼저 머지됐으면 같은 경로의 임시 화면을 이 컴포넌트로 바꾸고, 이 토픽이 먼저 머지되면 staff-ui가 임시 화면 대신 이 컴포넌트를 연결한다.
- 들어오면 `computeLock(state)`를 다시 계산한다. 잠겨 있으면 남은 조건 목록("확인 안 한 줄 n개", "빨강 n개", "병동 전화 없음", "문장 틀 없음")과 [확인으로 돌아가기]만 보인다. 잠금이 풀렸는데 `buildView`가 실패하면 "문장 틀 없음"으로 잠근다.
- 왼쪽 미리보기: 같은 `BookletPrint`를 화면 CSS로 A4 폭(210mm) 종이 모양에 장마다 한 장씩 보인다. [이전 장]·[다음 장]·"장 n/N", PageUp/PageDown. 실제 쪽 나눔은 브라우저 인쇄 미리보기가 정한다(§4).
- 오른쪽 QR 패널: `encodeQr` 결과 QR, 또는 `tooManyMeds` → "약이 7개를 넘어 QR을 만들지 않습니다. 인쇄 책자만 드리세요", `tooLong`·`qrError` → "내용이 길어 QR을 만들 수 없습니다. 인쇄 책자만 드리세요"(원본 §3.5).
- [인쇄]: `await document.fonts.ready` → `window.print()`. `@media print`에서는 앱 화면을 숨기고 책자만 찍는다. [확인으로 돌아가기]는 `onBack()`을 부르고, 앱 연결에서 `onBack`이 `view: "confirm"`으로 바꾼다.

### 3.5 환자 화면 (`p/index.html` → `src/patient/`)
- Vite 다중 페이지(`build.rollupOptions.input`에 `p/index.html`). QR 주소는 `/p/`(끝 `/`)로 정적 index를 바로 받는다.
- 시작: `decodePayload(location.hash)` → `buildView`. 실패하면 오류 화면: "책자를 다시 받아 주세요"를 5개 언어 `fixed`로 모두 보이고 `119`·`1345` 버튼. 성공하면 `<html lang>`을 책자 언어로.
- 홈: 상단 책자 언어 이름 + 제목 띠(변경표 A-16: 언어 표시만), 6개 카드(높이 48px 이상, 폭 100%). 메뉴 이동은 `history.pushState`(주소 해시는 그대로)로 하고, 휴대폰 뒤로 가기로 홈에 돌아온다(새 `fixed` 키를 두지 않으므로 홈 버튼은 없다). 메뉴 화면이 열리면 제목에 초점을 옮긴다. 같은 탭에서 해시만 바뀌면 새 해시로 다시 시작한다.
  1. 다시 보기: 뷰의 모든 장을 같은 순서로(본문 17px 이상)
  2. 질문 만들기: §3.6
  3. 이럴 땐?: `callIf` 문장만 + 큰 `tel:` 버튼(119, 병동 전화). 앱이 기준값을 만들지 않는다(FR-16)
  4. 다음 진료·약: 다음 진료 날짜·시간·과 이름(언어 파일 `departments`, foundation 머지로 이미 있음) + [캘린더에 추가]. 약 시간표: 퇴원일부터 `days`일의 날짜 줄, 오늘 줄 강조, 칸을 누르면 복용 체크 토글(시간표는 최대 90일). `irregular` 약은 체크 칸 없음
  5. 응급 카드: 한국어 크게 + 항목 이름 병기
  6. 도움 전화: `1345`(운영 시간)·`1577-1366`(24시간)·`119`, 모두 `tel:`
- 복용 체크 저장: `localStorage["mediclear.doses.<id>"]` = `{ "<YYYY-MM-DD>|<medIndex>|<slot>": true }`. `<id>`는 해시 문자열 SHA-256의 앞 8자리(책자 내용은 저장하지 않는다).
- `.ics`(`src/patient/ics.ts`): RFC 5545, CRLF. `VCALENDAR`(`VERSION:2.0`, `PRODID`) + `VEVENT`(`UID` 난수, `DTSTAMP` UTC, `SUMMARY` = 책자 언어 "병원 진료" + 과 이름). 시간이 있으면 서울 시간(+09:00)을 UTC로 바꿔 `DTSTART`·`DTEND`(1시간), 없으면 `DTSTART;VALUE=DATE` 하루 종일. 환자 이름은 넣지 않는다. Blob(`text/calendar;charset=utf-8`)을 `next-visit.ics`로 내려받는다. 다음 진료가 없으면 버튼을 두지 않는다.

### 3.6 질문 만들기 (FR-15)
- 서버 `api/question.ts`: 요청 `{ lang, text: 1~500자 }`(넘으면 400), pipeline `callStructured`로 응답 스키마 `{ ko: string }`. 시스템 프롬프트: 환자가 쓴 질문을 한국어로 옮기기만 하고, 답·조언·판단을 더하지 않는다. 요청 본문은 로그에 남기지 않는다. 빈도 제한은 IP당 분당 10회(변경표 A-05) — `docs/deploy.md`의 방화벽 규칙 표에 `rate-limit-question` 한 줄을 더한다(규칙 4개). 요청 본문 상한 4,000바이트(넘으면 413), 다른 출처 403, 출력 토큰 상한 10,620. 모델 형식 오류 2번·업스트림 실패·공백뿐인 번역은 502. 계약 스키마는 `src/patient/questionContract.ts`를 서버·클라이언트가 함께 쓴다.
- 클라이언트: 책자 언어 입력 칸, 추천 질문 3개 버튼(누르면 입력 칸에 채움, `fixed`), [한국어로]. 결과는 한국어를 28px 이상으로 크게, 원문은 아래, "AI 번역" 표시. 질문 목록은 `localStorage["mediclear.questions.<id>"]`에 최대 20개(휴대폰에만). `navigator.onLine === false`이거나 오류(pipeline `callApi` 오류 종류)면 입력을 유지하고 "인터넷 연결 후 다시 시도" + `1345` 버튼(변경표 A-06). 재시도 0회.

### 3.7 오프라인 (`vite-plugin-pwa`)
- `generateSW`, Service Worker는 환자 진입점에서만 등록한다(`injectRegister: null`, `src/patient/main.tsx`에서 `registerSW`). 설정은 `scripts/pwaOptions.ts`. `registerType: "autoUpdate"`(첫 방문에 바로 페이지를 제어해야 오프라인 다시 열기가 된다), `scope: "/p/"`(의료진 앱은 제어하지 않는다).
- precache: 빌드 결과의 html·js·css(기본 `globPatterns`)와 아이콘 SVG. 의료진 앱 진입 HTML·main 번들(`index.html`, `assets/main-*`)은 `globIgnores`로 뺀다. 글꼴(`*.woff2`)은 `runtimeCaching` CacheFirst(캐시 `patient-fonts`, 최대 60개) — 처음 열 때 쓴 글자 묶음이 저장된다(중국어 글꼴 전체를 미리 받지 않는다). `/api/`는 NetworkOnly(workbox 정규식은 전체 주소에 맞추므로 경로로 판단하는 함수). `navigateFallback: "/p/index.html"`, `navigateFallbackAllowlist: [/^\/p\//]`.
- 첫 진입은 인터넷이 필요하다(원본 §3.2, 변경표 C-12).

### 3.8 foundation 계약 보완
foundation 스펙 §3.4의 `fixed` 키. 아래 키는 foundation 머지로 5개 언어 파일에 이미 있고 F3 ③이 언어 간 키 일치를 검사한다. 이 토픽은 키를 쓰고, 값이 비었거나 문구를 고쳐야 하면 5개 언어 파일을 함께 고친다키를 더해야 하면 5개 언어 파일과 함께 `src/phrases/schema.ts`의 `FIXED_KEYS`도 고친다(그래야 `loadPhrases()`가 통과한다). 지금 쓰는 키는 모두 이미 있어 변경이 필요 없다.
- `fixed.chapters.*`(장 제목 10개), `fixed.disclaimer`, `fixed.aiBadge`, `fixed.aiNote`, `fixed.scanQr`, `fixed.record.*`(날짜·체온·통증·복용), `fixed.help.*`(1345·다누리·119 이름과 운영 시간), `fixed.questions.q1~q3`, `fixed.emergency.*`(수술·시술·약·알레르기·병동 전화), `fixed.menu.*`(6개), `fixed.patient.*`(오류 화면·오프라인·[한국어로]·[캘린더에 추가]·캘린더 제목), `fixed.langName`(언어 이름, 예: vi `Tiếng Việt`).
- ko 파일의 같은 키는 한국어 병기(질문 쪽·응급 카드)에 쓴다.

### 3.9 테스트
- 단위: 페이로드 왕복(예시 10건, URL 바이트 수 기록 — Q-1), 상한 두 경우, `decodePayload` 오류 4종, `buildView` 장 순서·기록표 줄 수(7·14 경계), `.ics` 내용(시간 있음·없음), `api/question.ts` 검증.
- 컴포넌트(Testing Library, `CheckState` fixture): 출력 화면 C(O3) — 잠금 풀림·잠김, QR 불가 두 경우, 장 넘김(버튼·PageUp/PageDown), [인쇄]의 `document.fonts.ready` → `window.print` 순서(둘 다 대체), [확인으로 돌아가기] → `onBack`, Tab 순서.
- 출력 화면 C 전체 흐름 e2e(입력 → 처리 → 확인 → [인쇄 · QR 만들기] → 출력 화면 C, axe 포함): §4 "staff-ui와 병렬" 규칙대로 두 토픽 중 나중에 머지하는 쪽이 더한다.
- e2e(Playwright): A4 PDF 쪽별 검사(O2), 360px × 4개 언어 × 홈과 6개 메뉴(O4), `.ics` 내려받기, 복용 체크 새로고침, 질문 mock 성공·실패·오프라인(O5), 오프라인 다시 열기(O6, `vite preview` 빌드).
- 접근성: `@axe-core/playwright`(변경표 A-15)로 환자 홈 검사, 위반 0. 출력 화면 C의 axe 검사는 위 전체 흐름 e2e에 들어간다(이 토픽이 나중에 머지될 때만 이 토픽이 더한다).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| 하나의 페이로드 | A4와 환자 화면 모두 `toPayload` → `buildView`로 그린다 | "종이와 QR 화면은 같은 내용"(원본 §3.2)을 구조로 보장한다 |
| 복용 문장 | 페이로드에 넣지 않고 `meds` + `fillDose`로 다시 만든다 | 바이트를 아끼고, 같은 함수라 문장이 같다 |
| 모든 쪽 바닥글 | `position: fixed` 바닥글. 의료진 PC 브라우저는 크롬·엣지(Chromium) 기준 [가정] | 크롬은 `@page` 여백 상자를 구현하지 않고, 고정 상자는 모든 쪽에 반복된다(리서치) |
| 미리보기 쪽 넘김 | 장 단위. 실제 쪽 나눔은 브라우저 인쇄 미리보기 | 브라우저 안에서 인쇄 쪽 나눔을 미리 계산할 수 없다 |
| 환자 주소 | `/p/#<payload>`(끝 `/`) | 정적 index를 리다이렉트 없이 받아 해시가 그대로 남는다 |
| 복용 체크 저장 | 해시 SHA-256 앞 8자리를 키로 휴대폰에만 | 책자를 구분하되 책자 내용은 저장하지 않는다(FR-17) |
| `.ics` 시간 | 서울 시간을 UTC로 바꿔 적는다(`VTIMEZONE` 없음) | 한국은 서머타임이 없어 변환이 정확하고, TZID에 필요한 `VTIMEZONE`을 피한다 |
| 글꼴 오프라인 | precache하지 않고 처음 쓸 때 저장(CacheFirst) | 중국어 글꼴 전체(수 MB)를 첫 진입에 받지 않는다 |
| 질문 번역 | 응답 스키마 `{ ko }` 하나, 프롬프트로 답 금지 | PRD FR-15 "답하지 않음" |
| 언어 표시 | 언어 이름만 표시, 바꾸기 없음 (변경표 A-16) | 자유 문장은 책자 언어로만 번역돼 있다 |
| 기록표 줄 수 | 최장 복용 일수, 7~14줄 [가정] (변경표 A-17) | PRD FR-12는 "날짜별"만 정했다 |
| staff-ui와 병렬 | staff-ui(#5)와 동시에 진행한다. 출력 화면 C는 `src/output/OutputScreen.tsx`(props `{ state, onBack }`)로 만들고 컴포넌트 테스트로 검증한다. `App.tsx`의 `output` 자리 연결과 출력 화면 C 전체 흐름 e2e(axe 포함)는 두 토픽 중 나중에 머지하는 쪽이 `develop`을 merge한 뒤 더한다. 같은 경로가 충돌하면 이 토픽의 컴포넌트를 남긴다 | 결과: 이 토픽이 먼저 `develop`에 머지되므로(구현 끝 시점 `origin/develop`에 staff-ui 없음) 앱 연결과 전체 흐름 e2e는 staff-ui가 맡는다. 이 토픽이 staff-ui 코드에 기대는 곳은 앱 연결 몇 줄뿐이다(`CheckState`·`computeLock`·`departments`·`fixed`는 이미 머지됨). 출력 화면까지 가는 e2e는 입력·확인 화면이 있어야 하므로 둘 다 머지된 쪽에서만 돌릴 수 있다 |

## 5. Non-goals

- 복용 알림(푸시), 언어 바꾸기, 계정, 책자 서버 저장·이력
- 의료진 화면 오프라인
- PDF 파일 내려받기(브라우저 인쇄의 "PDF로 저장"으로 대신)
- 질문에 대한 답, 답했는지 자동 판정
- 판정·처리 흐름·확인 화면(#2~#5)

## 6. Open Questions

| ID | 질문 | 지금 처리 |
|----|------|-----------|
| Q-1 | 예시 10건의 실제 URL 바이트(긴 베트남어·태국어·중국어 자유 문장) | 단위 테스트로 측정해 기록한다. 많이 넘으면 다음 버전에서 짧은 키를 검토한다(변경표 A-04 실측) |
| Q-2 | 도움 전화 번호·운영 시간 | 인쇄 전 다시 확인(PRD Q-6). `help-lines.json`과 `fixed.help` 한 곳에 둔다 |
| Q-3 | 기록표·응급 카드 항목, 교육 아이콘이 문화마다 다르게 읽히는지 | PRD Q-7과 함께 의료진·원어민 검토 |
| Q-4 | 메신저 앱 안 브라우저에서 `.ics`가 열리는지 | 다음 진료 날짜를 글로도 보인다. 휴대폰 2종 수동 확인(PRD FR-14) |
| Q-5 | 중국어 글꼴의 첫 진입 데이터 양 | unicode-range로 나뉜 파일 중 쓴 글자 묶음만 받는다. 실측해 기록 |

## 7. Related Documents

- 원본 스펙: `docs/_local/backlog-split/medi-clear/spec.md` §3.2·§3.5·§3.6 C·D·E
- foundation 스펙 §3.2~3.4, check-engine 스펙 §3.6(`computeLock`), pipeline 스펙 §3.2(`callStructured`·`callApi`), staff-ui 스펙 §3.1(출력 화면 자리)·§4(병렬 규칙)
- PRD: `docs/MediClear_PRD_제출.md` FR-11~18, 6장 C·D
- PRD 결정 변경표: `docs/MediClear_PRD_결정_변경표.md` (A-04~06, A-11, A-15~17, C-11, C-12, D-05)
- 리서치: `docs/research/research-medi-clear-output-patient-20261209163544.md`
- GitHub 이슈: smalljiny/medi-clear#6
