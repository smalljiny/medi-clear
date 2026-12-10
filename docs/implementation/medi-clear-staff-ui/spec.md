# medi-clear-staff-ui Spec

**Status**: Draft
**Date**: 2026-12-09
**Author**: @smalljiny

> **Scope**: PRD FR-01(입력)·FR-02(교육 체크·추천)·FR-09(확인 화면)·FR-10(출력 잠금)·FR-19(오류 안내)의 의료진 PC 화면. 앱 뼈대(화면 전환·상단 바·이 PC 기억), 입력 화면 A, 처리 화면, 확인 화면 B를 만든다. 출력 화면 C(A4 미리보기·QR 패널)는 #6이 맡고, 이 토픽은 출력 잠금이 풀린 [인쇄 · QR 만들기]로 출력 화면에 넘어가는 데까지다. 원본 스펙 `docs/_local/backlog-split/medi-clear/spec.md`(이하 "원본 스펙") §3.2·§3.3·§3.6·§3.7을 구체화한다. GitHub 이슈 #5.

## 1. Overview

### 1.1 Background
PRD 6장 시안 A(입력)·B(확인)를 구현한다. 처방 읽기(#3), 판정(#2), AI 처리 흐름(#4)은 이미 함수로 정해져 있고 이 화면은 그 함수만 부른다. 확인 화면은 키보드로 빠르게 훑고(Enter 확인) 빨강은 고치기·빼기만 할 수 있어야 한다(FR-09).

### 1.2 Purpose
- 앱 뼈대: `view` 상태(`input`·`processing`·`confirm`·`output`), 상단 바와 단계 표시, 병동 전화·마지막 언어 기억
- 입력 화면 A: 줄 번호 메모 편집기, 언어, 교육 체크(추천), 처방 탭 3종, 책자 정보 칸, [책자 만들기]
- 처리 화면: 단계와 완료 문장 수, 실패 시 입력 화면으로 돌아가 입력 유지
- 확인 화면 B: 요약, 문장 표(키보드), 메모 칸, 약 표, 뺀 문장, 출력 잠금과 남은 조건

### 1.3 Coupling Rationale
확인 화면은 입력 화면이 만든 처리 결과로만 열리고, 두 화면은 같은 앱 상태·단계 표시·디자인 토큰을 쓴다. 입력 화면만 병합하면 [책자 만들기] 뒤가 없고, 확인 화면만 병합하면 들어갈 수 없다.

## 2. Goals

| ID | 목표 | 검증 기준 |
|----|------|-----------|
| S1 | 입력 화면 A (FR-01·02) | 메모가 비면 [책자 만들기]가 잠기고 이유 문구를 보인다(FR-01). 병동 전화가 없으면 잠그지 않고 "병동 전화가 없으면 인쇄·QR이 잠깁니다" 경고를 보인다. 새로고침 뒤 병동 전화·마지막 언어가 채워진다. 처방 탭 3종이 #3 함수로 약 표 미리보기·실패 목록을 보인다. 스캔 PDF는 "전산에서 PDF로 저장해 주세요"로 거절한다. 메모에 «술»이 있으면 `NO_ALCOHOL`이 "추천"으로 미리 체크되고, 해제하면 다시 체크되지 않는다 |
| S2 | 처리와 실패 (FR-19) | 처리 중 단계(정리→검사→번역→역번역)와 완료 문장 수를 보인다. 정리 실패·60초 초과면 입력 화면으로 돌아가 메모·체크·처방·정보 칸이 그대로이고, 오류 종류별 문구와 [다시 시도]가 있다(mock API e2e) |
| S3 | 확인 화면 B (FR-09) | 상단에 "확인 n/m · 빨강 k · 노랑 j". 4열(메모 원문·정리된 한국어·역번역·상태), 상태는 색+글자. 검수 문장은 역번역 칸에 코드. Enter = 확인 후 다음 줄, ↑↓ = 줄 이동. 빨강·`forwardFailed` 줄은 Enter로 확인되지 않는다. 줄 안 [고치기] → 다시 검사 → "확인 전", 메모 칸 수정 → 영향받은 줄 "확인 전", 약 표 [고치기], 실패 문장 [다시 시도], 뺀 문장 [되돌리기]가 각각 동작한다(컴포넌트 테스트 + e2e) |
| S4 | 출력 잠금 (FR-10·19) | 확인 안 한 줄 1개 / 빨강 1개 / 병동 전화 없음 / 선택 언어 문장 틀 1개 없음 — 네 경우 각각 [인쇄 · QR 만들기]가 비활성이고 버튼 옆에 남은 조건이 보인다(e2e). 문장 틀이 없으면 화면 맨 위와 버튼 옆에 데이터 오류 안내가 있다. 확인 완료 뒤 무엇이든 고치면 다시 잠긴다 |
| S5 | 키보드·접근성 | 마우스 없이 입력 → 처리 → 확인 → [인쇄 · QR 만들기] → 출력 화면 진입까지(e2e). 포커스 링 2px `primary`가 모든 포커스 대상에 보인다. 입력·확인 화면의 `@axe-core/playwright` 검사 위반 0 |

## 3. Architecture

### 3.1 앱 뼈대 (`src/app/`)
- `App.tsx`: `useReducer`로 `view: "input" | "processing" | "confirm" | "output"`을 바꾼다. URL 라우터를 쓰지 않는다. 환자 화면 `/p`는 #6의 별도 진입점이다.
- `output` 화면은 `src/output/OutputScreen.tsx`(props `{ state: CheckState, onBack }`)를 그린다. output-patient(#6)와 병렬로 진행하므로 §4 "output-patient와 병렬" 규칙을 따른다: #6이 아직 머지되지 않았으면 같은 경로·같은 props의 임시 화면(잠금을 다시 계산해 풀렸는지 표시, [확인으로 돌아가기])을 두고, #6이 먼저 머지됐으면 임시 화면을 만들지 않고 #6의 컴포넌트를 연결한다. 실제로는 #6이 먼저 머지되어 #6의 `OutputScreen`을 `OutputView`로 감싸 연결했다(화면 진입 포커스용 숨긴 h1 포함).
- 앱 상태: `{ draft: DraftForm, dismissedCodes, rx: { source, meds, errors, sourceText, removedCount } | null, run: { state } | null, error: ApiErrorKind | null }`(`ApiErrorKind`는 pipeline `callApi` 오류 `kind` 유니온을 `src/pipeline/aiClient.ts`에서 export해 쓴다). `DraftForm`은 입력 칸 값을 문자열 그대로 담는 폼 상태이고("날짜 없이 시간만" 같은 편집 중 값은 `BookletInput` 스키마에 담을 수 없다), [책자 만들기]를 누를 때 `toBookletInput`이 검증해 `BookletInput`으로 바꾼다. `dismissedCodes`는 의료진이 해제한 추천 교육 코드(§3.2). 메모·환자 정보는 저장하지 않으므로 새로고침하면 사라진다(PRD 3장). 화면을 떠나려 하면 `beforeunload` 경고를 띄운다(입력이나 처리 결과가 있을 때).
- `usePrefs()`: 병동 전화·마지막 언어만 `localStorage["mediclear.prefs"]`에 둔다(`useSyncExternalStore`). JSON이 깨졌으면 무시하고 빈 값으로 시작한다.
- 공통: 흰 상단 바 + 1px 구분선, 지금 단계 2px 파란 밑줄, 본문 17px, 상태 배지(색+글자), 포커스 링 2px `primary`. foundation `src/styles/tokens.ts`를 CSS 변수로 쓰고 컴포넌트 라이브러리는 쓰지 않는다(변경표 D-05).
- 화면 문구는 `src/app/strings.ko.ts`(의료진 화면은 한국어만).

### 3.2 입력 화면 A (`src/app/input/`)
1280px 기준 왼쪽 60% `MemoEditor`, 오른쪽 40% 나머지, 아래 고정 [책자 만들기].
- `MemoEditor`: textarea(`wrap="off"`, 접근성 이름 "교육 메모") + 왼쪽 줄 번호 칸(`aria-hidden`, 스크롤 동기화, 커서 줄 강조). 줄 번호는 빈 줄도 센다(pipeline §3.1과 같은 번호).
- `LanguageRadio`: en·zh·vi·th. 고르면 그 언어의 고정 문구·복용 틀 전체가 있는지 확인하고(원본 §3.3 문장 틀 완비 ①, foundation `loadPhrases`), 없으면 데이터 오류 안내를 보인다.
- `EducationChecklist`: FR-02 15개를 네 묶음(어떻게 먹나·하면 안 되는 것·이상하면·보관)으로. 메모·처방 용법 글자에서 `src/data/education-keywords.ko.json`(코드 → 키워드 목록, 예: `NO_ALCOHOL` → 술·음주·알코올)을 찾으면 그 코드를 미리 체크하고 "추천" 표시를 단다. 의료진이 해제한 코드는 기록해 두고 다시 체크하지 않는다.
- `PrescriptionTabs`: [KR Core 파일](끌어 놓기·파일 선택, `parseKrCore`) · [처방전 PDF](`extractPdfText` → `parsePrescriptionText`) · [텍스트](붙여 넣기 → `parsePrescriptionText`). 결과는 약 표 미리보기와 실패 목록. 거절 문구: `notTextPdf` → "전산에서 PDF로 저장해 주세요", `unreadable` → "PDF를 열 수 없습니다", `parsePrescriptionText` 실패 → §3.3의 오류 종류별 문구, KR Core 실패 → "KR Core 처방 파일이 아닙니다"와 이유. PDF·텍스트는 "이름·주민번호 n줄을 지우고 보냈습니다"를 보인다. 처방을 다시 넣으면 이전 처방을 바꾼다.
- 책자 정보 칸: 퇴원일(필수, 기본값 오늘), 환자 이름(선택, "인쇄 표지에만 씁니다" 안내), 다음 진료(날짜·시간·과 선택 — 과 목록은 `ko.json`의 `departments` 키, §3.6), 알레르기, 수술·시술(선택), 병동 전화(값이 있을 때만 숫자·하이픈 9~13자 형식 검사, 비어 있으면 경고만).
- [책자 만들기]: 메모가 비었거나, 안내책자 언어를 고르지 않았거나(`BookletInput.lang` 필수), 값을 넣은 칸의 형식이 틀리거나, 처방을 읽는 중이면 잠기고 이유를 보인다(처방 읽는 중에는 "처방을 읽는 중…"). 처방 읽기가 끝나기 전에 입력 화면을 떠나면 늦게 도착한 읽기 결과는 버리고, 앱 상태도 입력 화면이 아닐 때 처방을 바꾸지 않는다. 누르면 `processing`으로 바꾸고 `runPipeline`을 부른다.

### 3.3 처리 화면
- `onProgress`로 단계(정리 → 검사 → 번역 → 역번역)와 완료 문장 수를 보이고, 단계가 바뀌면 `aria-live="polite"`로 읽는다.
- 실패하면 `input`으로 돌아가 입력을 그대로 두고 화면 위에 문구와 [다시 시도]를 보인다: `timeout` → "60초 안에 응답이 없었습니다", `rateLimited` → "잠시 후 다시 시도해 주세요", `network` → "인터넷 연결을 확인해 주세요", 그 밖 → "책자를 만들지 못했습니다. 다시 시도해 주세요".

### 3.4 확인 화면 B (`src/app/confirm/`)
- 상단 고정 요약 "확인 n/m · 빨강 k · 노랑 j"(m = 빼지 않은 문장 수 + 약 표 행 수). 문장 틀이 없으면(`missingTemplate`) 맨 위에 "<언어> 문장 틀 없음: <틀 ID> — 관리자에게 알려 주세요".
- `ConfirmTable`: 줄 = 빼지 않은 문장, 항목(section) 순서. 열: 메모 원문(`memo` 근거는 근거 줄 번호와 글자, `checked`는 "체크한 교육", `prescription`은 "처방 n행") · 정리된 한국어 · 역번역(`phrase`·`dose`는 코드, 실패면 실패 표시) · 상태 배지(통과·검수 문장·노랑·빨강, 확인한 줄은 ✓). 체크한 교육과 합쳐진 메모 문장(check-engine §3.1)은 메모 원문 칸에 "체크한 교육" 표시를 함께 단다(`input.checkedCodes`에 코드가 있으면). 빨강·노랑 줄 아래에 이유 목록.
  - 키보드: 줄 목록은 Tab 정지점 하나(roving tabindex). ↑↓ 줄 이동, Enter 확인 후 다음 줄(빨강·`forwardFailed`면 확인하지 않고 이유를 `aria-live`로 읽음), Tab은 지금 줄 아래의 [고치기]·[빼기]·[다시 시도]로, Esc는 편집 취소 후 줄로 돌아간다.
  - [고치기]: 줄 안 편집(문장 글자, 근거 줄 선택 — 현재 메모 줄 목록). 저장하면 `recheck(state, { kind: "sentence", … })`, `free` 문장이면 이어서 `retrySentence`. 그 줄은 "확인 전".
  - [빼기]: `recheck(state, { kind: "remove", id })`. [다시 시도]: `retrySentence`(`forwardFailed`·`backFailed` 줄에만).
- `MemoPanel`(왼쪽): 메모 줄 수정·추가. 저장하면 바뀐 줄마다 `recheck(state, { kind: "memoLine", … })`. 재정리는 하지 않는다(원본 §3.3).
- `MedTable`: 처방 원문(`sourceText`)을 나란히. 행마다 상태 배지, Enter 확인, [고치기](원본 §3.3 표의 필드: 제품명·1회량·단위·횟수·시간 칸·식사·일수·용법 문장) → `recheck(state, { kind: "med", … })`, 자유 용법 문장이 생기거나 바뀌면 `retrySentence`.
- `RemovedList`: 뺀 문장 목록(접힘), [되돌리기] → `recheck(state, { kind: "restore", id })`.
- [인쇄 · QR 만들기]: `computeLock(state).outputLocked`가 `false`일 때만 활성. 잠겨 있으면 버튼 옆에 남은 조건 목록: `unconfirmed` → "확인 안 한 줄 n개", `red` → "빨강 n개", `noWardPhone` → "병동 전화 없음", `missingTemplate` → "문장 틀 없음". 병동 전화는 확인 화면 아래 고정 영역([인쇄 · QR 만들기] 옆)의 칸에서 바로 입력할 수 있다. 누르면 `view: "output"`.
- 모든 수정은 check-engine 함수가 돌려준 새 `state`로 바꾸고, 잠금은 그때마다 다시 계산한다.

### 3.6 foundation 계약 보완
foundation 스펙 §3.4(언어 파일 키)의 `departments`. foundation 머지로 5개 언어 파일에 이미 있으므로(`IM`·`GS`·`OS`·`OG`·`PED`·`NS`·`URO`·`CS`) 이 토픽은 쓰기만 한다. 과를 더해야 하면 5개 언어 파일을 함께 고친다.
- `departments`: 과 코드 → 과 이름(예: `GS` → 외과 / General Surgery). foundation F3 ③(언어 간 키 집합 일치, 빈 값 없음)이 검사한다.
- `BookletInput.nextVisit.deptCode`는 이 키의 코드 중 하나다. 의료진 화면은 `ko.json`의 `departments`로 선택 목록을 만들고, 책자·환자 화면(#6)은 책자 언어 파일로 과 이름을 보인다.

### 3.5 테스트
- 컴포넌트(Testing Library): 메모 줄 번호, 추천 체크·해제 기억, 확인 표 키 동작, 잠금 조건 문구, `usePrefs` 깨진 JSON.
- e2e(Playwright, `page.route`로 `/api/*` mock — pipeline `fixtures/api/`): 키보드만으로 끝까지, 잠금 네 경우, 처리 실패 뒤 입력 유지, 새로고침 뒤 병동 전화·언어 유지, 스캔 PDF 거절(prescription `fixtures/prescriptions/scanned.pdf`). 이 토픽이 output-patient보다 나중에 머지되므로 출력 화면 C 전체 흐름 e2e(`e2e/flow/output-flow.spec.ts`, axe·인쇄 에뮬레이션 포함)도 더한다(§4 "output-patient와 병렬"). 처방 mock에 빨강 행이 있어 출력 잠금을 풀 수 없으므로 이 e2e는 처방 없이 진행한다(처방 포함 흐름은 이슈 #16).
- 접근성: `@axe-core/playwright`(개발 의존성, 변경표 A-15)로 입력·확인 화면 검사, 위반 0.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| 출력 화면 C | #6으로 옮긴다. #5는 출력 화면 진입까지 | A4 미리보기·QR은 #6이 만든다. 이슈 #5·#6 본문을 맞춰 고친다 |
| 화면 전환 | 라우터 없이 `useReducer` | 의료진 화면은 3단계 흐름뿐이다. 새 라이브러리를 더하지 않는다 |
| 이 PC 기억 | 병동 전화·마지막 언어만 `localStorage` | PRD FR-01. 메모·환자 정보는 저장하지 않는다(PRD 3장) |
| 확인 표 키보드 | 줄 목록 Tab 정지점 하나, ↑↓·Enter·Tab·Esc | WAI-ARIA 키보드 관례(리서치), PRD FR-09 Enter 확인 |
| [책자 만들기] 잠금 | 메모가 비었을 때, 언어를 고르지 않았을 때, 형식 오류, 처방을 읽는 중. 병동 전화 없음은 경고 | PRD FR-01. 언어는 `BookletInput` 필수 값이다. 처방을 읽는 중에 처리를 시작하면 약 표와 처방 원문이 다른 처방을 가리킬 수 있다. 병동 전화는 FR-10 출력 잠금에서 막는다 |
| 교육 추천 | 키워드가 있으면 미리 체크 + "추천", 해제한 코드는 다시 체크하지 않는다 | PRD FR-02 "미리 체크해 추천, 최종 선택은 의료진" |
| 접근성 자동 검사 | `@axe-core/playwright` 개발 의존성 (변경표 A-15) | 자동 위반을 CI에서 막고, 키보드는 e2e로 따로 확인한다 |
| output-patient와 병렬 | output-patient(#6)와 동시에 진행한다. 출력 화면 자리(`src/output/OutputScreen.tsx`, props `{ state, onBack }`)의 연결과 출력 화면 C 전체 흐름 e2e(axe 포함)는 두 토픽 중 나중에 머지하는 쪽이 `develop`을 merge한 뒤 더한다. 같은 경로가 충돌하면 #6의 컴포넌트를 남긴다 | #6이 이 토픽에 기대는 곳은 앱 연결 몇 줄뿐이고, 출력 화면까지 가는 e2e는 두 토픽이 모두 있어야 돌릴 수 있다 |

## 5. Non-goals

- 출력 화면 C, A4 책자, QR, 환자 화면(#6)
- 판정 로직(check-engine), 처방 파싱(prescription), AI 호출·처리 흐름(pipeline)
- 모바일 의료진 화면, 한국어가 아닌 의료진 화면
- 작성 중인 책자 저장·복구

## 6. Open Questions

| ID | 질문 | 지금 처리 |
|----|------|-----------|
| Q-1 | 새로고침하면 작업 중 내용이 사라진다 | `beforeunload` 경고만. 저장하지 않는다 |
| Q-2 | 다음 진료 과 선택 목록 범위 | `departments`(§3.6)에 예시 세트에 쓰인 과만 넣고, 병동에서 쓰는 과를 받으면 더한다 |
| Q-3 | 교육 추천 키워드 목록 | 예시 세트로 만들고 약사 검토를 받는다(FR-02 [가정]과 함께) |
| Q-4 | 다음 진료에 날짜 없이 시간·과만 넣은 경우 | 확정: `nextVisit.date`가 필수(foundation §3.2)이므로 형식 오류로 보고 [책자 만들기]를 잠근 뒤 "다음 진료 날짜를 넣거나 시간·과를 지워 주세요"를 보인다 |

## 7. Related Documents

- 원본 스펙: `docs/_local/backlog-split/medi-clear/spec.md` §3.2·§3.3·§3.6·§3.7
- foundation 스펙 §3.2·§3.7, check-engine 스펙 §3.1·§3.5·§3.6, prescription 스펙 §3.1, pipeline 스펙 §3.2·§3.3
- PRD: `docs/MediClear_PRD_제출.md` FR-01·02·09·10·19, 6장 A·B
- PRD 결정 변경표: `docs/MediClear_PRD_결정_변경표.md` (A-01, A-15, D-05)
- 리서치: `docs/research/research-medi-clear-staff-ui-20261209162032.md`
- GitHub 이슈: smalljiny/medi-clear#5
