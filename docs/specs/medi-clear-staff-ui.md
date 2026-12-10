# MediClear Staff UI

> 의료진 PC 화면의 앱 뼈대(화면 전환·상단 바·이 PC 기억), 입력 화면 A, 처리 화면, 확인 화면 B를 제공한다. 입력은 `BookletInput`으로 검증해 처리 흐름에 넘기고, 처리 결과는 키보드로 훑어 확인하며, 잠금이 풀린 뒤에만 출력 화면으로 넘긴다.

## Overview

의료진 화면은 `view` 하나로 `input → processing → confirm → output`을 오간다. URL 라우터를 쓰지 않는다. 화면은 판정(`src/check`), 처방 읽기(`src/prescription`), 처리 흐름(`src/pipeline`) 함수만 부르고, 판정·번역 로직을 직접 갖지 않는다.

```
input ──[책자 만들기]──▶ processing ──성공──▶ confirm ──[인쇄 · QR 만들기]──▶ output
  ▲                          │                  ▲                              │
  └────── 실패(입력 유지) ────┘                  └────[확인으로 돌아가기]─────────┘
```

- 화면 문구는 `src/app/strings.ko.ts` 한 곳에 둔다. 의료진 화면은 한국어만 지원한다.
- 메모·환자 정보·처방은 저장하지 않는다. 이 PC에 기억하는 값은 병동 전화와 마지막 안내책자 언어뿐이다.
- 입력 칸은 문자열 그대로 담는 폼 상태(`DraftForm`)로 들고 있다가, [책자 만들기]를 누를 때 `toBookletInput`이 `BookletInputSchema`로 검증해 `BookletInput`으로 바꾼다.
- 확인 화면의 모든 수정은 `src/check`의 `recheck`가 돌려준 새 `CheckState`로 통째로 바꾸고, 출력 잠금은 렌더마다 `computeLock`으로 한 번 계산해 요약·표·버튼이 같은 판정을 쓴다.
- 출력 화면 C(A4 미리보기·QR 패널)는 `src/output/OutputScreen.tsx`가 그린다(`medi-clear-output-patient.md`). 이 문서는 그 화면으로 넘어가는 데까지와 `OutputView` 감싸기를 다룬다.
- 화면에 들어올 때 제목(h1, `tabIndex=-1`)으로 포커스를 옮겨 키보드·읽기 프로그램 사용자가 화면 처음부터 시작한다.

## Structure / Schema

### 모듈

| 파일 | 공개 API | 역할 |
|------|----------|------|
| `src/app/App.tsx` | `App({ initialState?, runPipeline?, retrySentence? })` | `useReducer`로 화면 전환, `TopBar`와 현재 화면 렌더 |
| `src/app/state.ts` | `View`, `DraftForm`, `RxState`, `AppState`, `AppAction`, `Prefs`, `createInitialState(prefs, today?)`, `appReducer`, `shouldWarnBeforeUnload` | 앱 상태와 리듀서 |
| `src/app/TopBar.tsx` | `TopBar({ view })` | 흰 상단 바: 앱 이름 + `StepIndicator` |
| `src/app/StepIndicator.tsx` | `StepIndicator({ view })` | 입력·확인·출력 3단계 표시(`aria-current="step"`). `processing`은 입력 단계로 본다 |
| `src/app/StatusBadge.tsx` | `StatusBadge({ status, confirmed? })` | 통과·검수 문장·노랑·빨강 배지(색 + 글자), 확인한 줄은 ✓ |
| `src/app/ProcessingScreen.tsx` | `ProcessingScreen({ progress })` | 처리 단계와 완료 문장 수 |
| `src/app/OutputView.tsx` | `OutputView({ state, onBack })` | 숨긴 h1 + `OutputScreen`(#6) 감싸기 |
| `src/app/usePrefs.ts` | `PREFS_KEY`, `parsePrefs`, `readPrefs`, `savePrefs`, `usePrefs()` | 이 PC 기억(`localStorage`) |
| `src/app/useRunPipeline.ts` | `useRunPipeline(dispatch, run?)`, `RunPipelineControl`, `RunPipelineFn` | `runPipeline` 실행과 진행률 보관 |
| `src/app/useBeforeUnload.ts` | `useBeforeUnload(active)` | 페이지를 떠나려 할 때 브라우저 경고 |
| `src/app/useHeadingFocus.ts` | `useHeadingFocus()` | 화면 진입 시 h1 포커스 |
| `src/app/useIsMounted.ts` | `useIsMounted()` | 비동기 작업이 끝난 뒤 사라진 컴포넌트를 갱신하지 않게 하는 확인 함수 |
| `src/app/date.ts` | `todayLocal(now?)` | 퇴원일 기본값(오늘, 로컬 날짜) |
| `src/app/strings.ko.ts` | `strings`, `apiErrorMessage(kind)` | 화면 문구, 오류 종류별 문구 |
| `src/app/app.css` | | 상단 바·입력·확인 화면 배치, 포커스 링 |
| `src/app/input/InputScreen.tsx` | `InputScreen({ state, dispatch, onBuild })` | 입력 화면 A 조립, [책자 만들기] 잠금 |
| `src/app/input/draft.ts` | `WARD_PHONE_PATTERN`, `validateDraft`, `fieldErrors`, `toBookletInput`, `analyzeDraft` | 폼 값 검증, `BookletInput` 변환 |
| `src/app/input/MemoEditor.tsx` | `MemoEditor({ value, onChange })` | 줄 번호 칸이 붙은 메모 편집기 |
| `src/app/input/LanguageRadio.tsx` | `LanguageRadio({ value, onChange, loadPhrases? })` | 안내책자 언어 en·zh·vi·th, 문장 틀 오류 알림 |
| `src/app/input/EducationChecklist.tsx` | `EducationChecklist(props)` | 교육 코드 15개 체크, 추천 반영 |
| `src/app/input/educationGroups.ts` | `EDUCATION_GROUPS`, `EDUCATION_CODE_ORDER` | 네 묶음과 전체 코드 순서 |
| `src/app/input/recommend.ts` | `recommendCodes(memo, meds, keywords)`, `applyRecommendations(checked, recommended, dismissed)` | 키워드 추천, 해제한 코드 제외 |
| `src/app/input/PrescriptionTabs.tsx` | `PrescriptionTabs(props)` | KR Core·PDF·글자 3탭, 읽기 결과와 실패 표시 |
| `src/app/input/readPrescription.ts` | `readKrCoreFile`, `readPdfFile`, `readPastedText`, `ReadOutcome` | 처방 3종을 `RxState` 또는 실패 문구로 변환 |
| `src/app/input/MedPreviewTable.tsx` | `MedPreviewTable({ meds })`, `medCells`, `label`, `koLabels` | 약 표 미리보기 |
| `src/app/input/BookletInfoFields.tsx` | `BookletInfoFields({ draft, errors, onChange })` | 퇴원일·환자 이름·다음 진료·알레르기·수술·시술·병동 전화 |
| `src/app/confirm/ConfirmScreen.tsx` | `ConfirmScreen({ state, onChange, onOutput, sourceText?, retrySentence?, phrases? })` | 확인 화면 B 조립 |
| `src/app/confirm/ConfirmTable.tsx`, `ConfirmRow.tsx` | `ConfirmTable(props)`, `ConfirmRow`, `hasReasons` | 문장 확인 표(4열), roving tabindex |
| `src/app/confirm/SentenceEditor.tsx` | `SentenceEditor`, `SentenceEdit` | 줄 안 [고치기] 편집기 |
| `src/app/confirm/MemoPanel.tsx` | `MemoPanel({ state, onChange, busy })` | 메모 줄 수정·추가 |
| `src/app/confirm/MedTable.tsx`, `MedEditor.tsx` | `MedTable(props)`, `MedEditor`, `MedFields` | 약 표 확인과 [고치기] |
| `src/app/confirm/RemovedList.tsx` | `RemovedList({ state, onChange, busy })` | 뺀 문장 목록, [되돌리기] |
| `src/app/confirm/OutputBar.tsx` | `OutputBar({ locked, messages, dataErrors, busy, onOutput })` | [인쇄 · QR 만들기]와 남은 조건 |
| `src/app/confirm/WardPhoneField.tsx` | `WardPhoneField({ value, busy, onChange })` | 확인 화면 병동 전화 칸 |
| `src/app/confirm/model.ts` | `summarize`, `sentenceRows`, `medRows`, `confirmSentence`, `confirmMed`, `evidenceLabel`, `lockMessages`, `dataErrorLines`, `medRetranslateIds`, `medErrorMessages`, `translateFailed` | 확인 화면이 쓰는 순수 함수 |
| `src/app/confirm/useRetranslate.ts` | `useRetranslate(retry?)`, `retranslateAndApply`, `Retranslate`, `RetrySentenceFn` | 공용 다시 번역 상태(`busy`·`errors`·`run`) |
| `src/app/confirm/useAnnouncement.ts` | `useAnnouncement()` | `aria-live` 알림 문구 |
| `src/data/education-keywords.ko.json` | 교육 코드 → 한국어 키워드 목록 | 교육 추천 키워드(15개 코드 전부) |
| `e2e/staff/*.spec.ts` | | 의료진 화면 e2e |
| `e2e/staff/support/` | `mockApi`, `buildToConfirm`·`confirmAll` 등, `axeViolations`, `tabTo`·`tabCycle`·`focusRingFailures` | e2e 도우미 |
| `e2e/flow/output-flow.spec.ts` | | 입력부터 출력 화면 C까지 전체 흐름 e2e |

### AppState

```ts
type View = 'input' | 'processing' | 'confirm' | 'output'

interface AppState {
  view: View
  draft: DraftForm                 // 입력 칸 값(문자열 그대로)
  dismissedCodes: string[]         // 의료진이 해제한 추천 교육 코드
  rx: RxState | null               // { source, meds, errors, sourceText, removedCount }
  run: { state: CheckState } | null  // 처리 결과(확인·출력 화면이 쓰는 검사 상태)
  error: ApiErrorKind | null       // 마지막 처리 실패 종류
}
```

`DraftForm`은 `memo`, `lang`(빈 문자열 허용), `checkedCodes`, `dischargeDate`, `patientName`, `nextVisitDate`·`nextVisitTime`·`nextVisitDept`, `allergies`, `procedures`, `wardPhone`이다. `createInitialState(prefs)`는 `lang`·`wardPhone`을 기억한 값으로, `dischargeDate`를 오늘로 채운다.

### AppAction

| 액션 | 결과 |
|------|------|
| `editDraft { patch }` | 입력 칸 값을 합친다 |
| `setRx { rx }` | `view === 'input'`일 때만 `rx`를 바꾼다. 그 밖의 화면이면 무시한다 |
| `startProcessing` | `view: 'processing'`, `error: null` |
| `processingFailed { kind }` | `view: 'input'`, `error: kind`. 입력·처방·해제 기록은 그대로 둔다 |
| `processingDone { state }` | `view: 'confirm'`, `run: { state }`, `error: null` |
| `updateRun { state }` | `run`만 새 검사 상태로 바꾼다(확인 화면의 모든 수정) |
| `goOutput` | `run`이 있을 때만 `view: 'output'`. 없으면 화면을 바꾸지 않는다 |
| `backToConfirm` | `view: 'confirm'` |
| `dismissCode { code }` | 해제한 코드에 더한다(이미 있으면 그대로) |

### 이 PC 기억

`localStorage["mediclear.prefs"]`에 `{ wardPhone?, lang? }` JSON 하나를 둔다. `usePrefs()`는 `useSyncExternalStore`로 구독하고 `storage` 이벤트에도 반응한다. `savePrefs(patch)`는 기억한 값에 patch를 합쳐 저장한다.

### 교육 키워드 데이터

`src/data/education-keywords.ko.json`은 `{ "<교육 코드>": ["키워드", …] }`이고 FR-02 교육 코드 15개를 모두 담는다(예: `NO_ALCOHOL` → 술·음주·알코올). `EducationChecklist`의 `keywords` prop 기본값이다.

## Behavior

### 화면 전환

| 상태 | 입력 | 결과 |
|------|------|------|
| `input` | [책자 만들기](잠금 없음) | `startProcessing` 후 `runPipeline` 실행 |
| `processing` | 처리 성공 | `confirm` |
| `processing` | 처리 실패 | `input` + 오류 문구와 [다시 시도] |
| `confirm` | [인쇄 · QR 만들기](잠금 해제) | `output` |
| `output` | [확인으로 돌아가기] | `confirm` |

- `view`가 `output`인데 `run`이 없으면 화면과 단계 표시 모두 `confirm`으로 맞춘다. `confirm`인데 `run`이 없으면 제목만 그린다.
- `useRunPipeline.start`는 처리 중에 다시 불리면 무시하고(`inFlightRef`), 앞선 실행의 진행률을 지운 뒤 `startProcessing`을 보낸다. 처리 흐름이 예외를 던져도 `aiFailed` 실패로 처리해 입력 화면으로 돌아간다. 화면이 사라진 뒤 도착한 결과는 버린다.
- `beforeunload`: 메모가 비어 있지 않거나 처리 결과(`run`)가 있으면 페이지를 떠날 때 브라우저 경고를 띄운다(`shouldWarnBeforeUnload`).
- 단계 표시는 입력·확인·출력 3단계이고 처리 화면은 입력 단계에 속한다.

### 입력 화면 A

1280px 기준 왼쪽 60%에 메모 편집기, 오른쪽 40%에 언어·교육 체크·처방·책자 정보 칸, 아래에 [책자 만들기]와 잠금 이유·경고 영역을 둔다.

- **메모 편집기**: `textarea`(`wrap="off"`, 접근성 이름 "교육 메모")와 왼쪽 줄 번호 칸(`aria-hidden`)이다. 줄 번호는 빈 줄도 센다. 줄 번호 목록은 textarea 스크롤만큼 `translateY`로 옮겨 맞추고, 커서가 있는 줄을 강조한다.
- **언어**: 라디오 en·zh·vi·th. 고른 언어(또는 한국어 원문 파일)의 문장 틀이 없으면 "<lang> 문장 틀 없음: <경로> — 관리자에게 알려 주세요"를 알리고 고르기는 막지 않는다. 고르면 마지막 언어로 기억한다.
- **교육 체크**: 15개 코드를 어떻게 먹나·하면 안 되는 것·이상하면·보관 네 묶음으로 보인다. 메모와 처방 약의 용법 글자(`freeText`)를 줄바꿈으로 이어(NFC 정규화) 키워드를 찾고, 찾은 코드를 미리 체크하며 "추천" 표시를 단다.
  - 키워드는 낱말 시작에서만 맞춘다(앞 글자가 문자열 시작·공백·문장부호·기호). `술` 바로 뒤에 `후`·`전`·`부위`가 오면 수술 후·전·부위로 보고 맞추지 않는다.
  - 추천 코드를 해제하면 `dismissCode`로 기록하고 이후 다시 체크하지 않는다. 의료진이 직접 체크한 코드와 이미 체크된 코드는 그대로 둔다.
- **처방 탭**: [KR Core 파일] · [PDF] · [글자 붙여 넣기]. 탭은 ←→·Home·End로 옮긴다. 읽기가 끝나면 약 표 미리보기(약 이름·1회 양·하루 횟수·복용 시점·일수)를 보이고, 처방을 다시 넣으면 이전 처방을 바꾼다. 읽는 동안 입력은 막히고 "처방을 읽는 중…"을 알린다.

  | 탭 | 읽기 | 실패·거절 문구 |
  |----|------|----------------|
  | KR Core 파일 | 끌어 놓기 또는 파일 선택, `parseKrCore` | "KR Core 처방 파일이 아닙니다" + 이유("JSON 형식이 아닙니다" / "처방(MedicationRequest)이 없습니다"). 항목별 오류는 "n번째 처방: 형식이 맞지 않아 읽지 못했습니다" / "약 정보가 맞지 않아 읽지 못했습니다" |
  | PDF | `extractPdfText` → `parsePrescriptionText` | 스캔 PDF "전산에서 PDF로 저장해 주세요", 열 수 없는 PDF "PDF를 열 수 없습니다" |
  | 글자 붙여 넣기 | `parsePrescriptionText`([읽기], 빈 글자면 비활성) | `ApiErrorKind`별 문구(아래 오류 문구) |

  PDF·글자 처방은 "이름·주민번호 n줄을 지우고 보냈습니다"를 보인다. 파일 읽기가 예외를 던지면 "처방을 읽지 못했습니다. 다시 시도해 주세요"를 보인다. 처방 읽기가 끝나기 전에 입력 화면이 사라지면 결과를 버린다.
- **책자 정보 칸**: 퇴원일(필수, 기본 오늘), 환자 이름(선택, "인쇄 표지에만 씁니다"), 다음 진료 날짜·시간·과(`ko.json`의 `departments` 키로 목록을 만든다), 알레르기, 수술·시술, 병동 전화. 오류가 있는 칸은 `aria-invalid`와 오류 문구를 보인다.

### [책자 만들기] 잠금

`analyzeDraft`가 막는 이유를 한 곳에서 계산한다. 이유가 하나라도 있으면 [책자 만들기]가 비활성이고, 이유 목록을 버튼 설명(`aria-describedby`)으로 잇는다.

| 이유 | 문구 |
|------|------|
| 메모가 비어 있음(공백뿐 포함) | 교육 메모를 입력해 주세요 |
| 안내책자 언어를 고르지 않음 | 안내책자 언어를 골라 주세요 |
| 퇴원일이 실제 있는 날짜가 아님 | 퇴원일을 실제 있는 날짜로 넣어 주세요 |
| 다음 진료 시간 또는 과만 있고 날짜가 없음 | 다음 진료 날짜를 넣거나 시간·과를 지워 주세요 |
| 다음 진료 날짜가 실제 날짜가 아님 | 다음 진료 날짜를 실제 있는 날짜로 넣어 주세요 |
| 다음 진료 시간이 HH:MM이 아님 | 다음 진료 시간을 HH:MM 형식으로 넣어 주세요 |
| 병동 전화에 값이 있는데 형식이 틀림(숫자·하이픈 9~13자) | 병동 전화는 숫자와 -로 9~13자를 넣어 주세요 |
| 처방 읽기 진행 중 | 처방을 읽는 중… |
| 폼 값은 통과했으나 `BookletInputSchema` 변환 실패(예: 처방 약 행 오류) | 입력값을 확인해 주세요 |

병동 전화가 비어 있으면 잠그지 않고 경고 "병동 전화가 없으면 인쇄·QR이 잠깁니다"만 보인다(출력 잠금에서 막는다). 이유·경고 영역은 `aria-live="polite"`다. 병동 전화는 바뀔 때마다 이 PC에 기억하고(`savePrefs`), 새로고침하면 병동 전화·마지막 언어가 채워진다. 새로고침하면 메모·처방은 사라진다.

### 처리 화면

- 단계 목록 정리 → 검사 → 번역 → 역번역에서 지금 단계에 `aria-current="step"`을 단다. 진행 알림이 없으면 정리 단계, `done`이면 역번역 단계로 본다.
- 번역·역번역 단계에서만 "완료/전체 문장" 수를 보인다. 단계 이름·문장 수가 바뀌면 `aria-live="polite"`로 읽는다.
- 실패하면 입력 화면으로 돌아가 입력(메모·체크·처방·정보 칸·해제 기록)을 그대로 두고, 화면 위 `role="alert"`에 오류 문구와 [다시 시도]를 보이며 [다시 시도]로 포커스를 옮긴다. [다시 시도]는 [책자 만들기]와 같은 잠금 규칙과 같은 `BookletInput`으로 다시 처리한다.

오류 종류별 문구(`apiErrorMessage`):

| `ApiErrorKind` | 문구 |
|----------------|------|
| `timeout` | 60초 안에 응답이 없었습니다 |
| `rateLimited` | 잠시 후 다시 시도해 주세요 |
| `network` | 인터넷 연결을 확인해 주세요 |
| `badRequest`, `aiFailed` | 책자를 만들지 못했습니다. 다시 시도해 주세요 |

### 확인 화면 B

위에서 아래로 데이터 오류 안내(문장 틀이 없을 때만), 제목·요약·"다시 번역 중" 상태, 본문(왼쪽 `MemoPanel`, 가운데 문장 표·약 표·뺀 문장), 아래 고정 영역(병동 전화 칸 + [인쇄 · QR 만들기])을 둔다.

- **요약**: "확인 n/m · 빨강 k · 노랑 j". m은 빼지 않은 문장 수 + 약 표 행 수다. 각 줄의 상태는 자체 상태와 `computeLock` 결과 중 가장 높은 것이다. 빨강 수 k는 상태 배지 기준이라 문장 틀 없음(`DATA`) 빨강도 센다.
- **데이터 오류 안내**: 책자 단위 틀 누락과 `DATA` 사유의 틀 ID마다 "<부분> 문장 틀 없음: <틀 ID> — 관리자에게 알려 주세요"를 화면 맨 위(`role="alert"`)와 [인쇄 · QR 만들기] 옆에 보인다. 부분 이름은 틀 ID 접두어(`ko`·언어·`ingredients`)에서 정하고, 모르는 접두어면 선택 언어 이름이다.
- **ConfirmTable**: 줄은 빼지 않은 문장이고 항목(section) 순서로 놓는다. 열은 메모 원문 · 정리된 한국어 · 역번역 · 상태다.
  - 메모 원문: 메모 근거는 "줄: 글자"(줄 번호는 1부터, 여러 줄이면 `·`로 잇는다), 체크한 교육은 "체크한 교육", 처방 근거는 "처방 n행". 체크한 교육과 합쳐진 메모 문장(`input.checkedCodes`에 코드가 있음)에는 "체크한 교육" 표시를 함께 단다.
  - 역번역: 검수·복용 문장은 코드, 번역 실패는 "번역하지 못했습니다", 역번역 실패는 "역번역하지 못했습니다".
  - 상태: 통과·검수 문장·노랑·빨강 배지(색 + 글자), 확인한 줄은 ✓. 빨강·노랑 줄 아래에 이유 목록을 보인다.
- **키보드 모델**: 줄 목록은 Tab 정지점 하나다(roving tabindex: 지금 줄과 그 줄의 버튼만 `tabIndex=0`).

  | 키 | 동작 |
  |----|------|
  | ↑ ↓ | 줄 이동(끝에서는 머문다) |
  | Enter | 그 줄을 확인하고 다음 줄로 이동 |
  | Tab | 지금 줄 아래의 [고치기]·[빼기]·[다시 시도]로 이동 |
  | Esc | 편집 중이면 편집을 취소하고 그 줄로 돌아간다 |

  Enter 확인은 거절될 수 있고, 거절 이유는 `aria-live`로 읽는다: 잠금 빨강 줄 "빨강 줄은 고치거나 빼야 확인할 수 있습니다", 번역 실패(`forwardFailed`) 줄 "번역하지 못한 줄은 다시 시도하거나 고쳐야 확인할 수 있습니다", 다시 번역 중 "다시 번역 중에는 확인할 수 없습니다". `DATA` 사유만 있는 빨강 줄은 확인할 수 있다(출력은 문장 틀 잠금이 막는다).
- **줄 동작**
  - [고치기]: 줄 안 편집기에서 문장 글자와 근거 메모 줄(현재 메모 줄 체크박스)을 고친다. 저장하면 `recheck(state, { kind: 'sentence', … })`를 적용하고 그 줄은 "확인 전"이 된다. 번역이 지워진 `free` 문장이면 이어서 다시 번역한다. 문장 글자가 비면 저장할 수 없다.
  - [빼기]: `recheck(state, { kind: 'remove', id })`. 뺀 뒤 포커스는 다음 줄, 없으면 앞 줄로 간다.
  - [다시 시도]: 번역 또는 역번역에 실패한 줄에만 보이고 그 문장을 다시 번역한다. 실패하면 줄 아래에 오류 종류별 문구를 보인다.
- **공용 다시 번역 상태**: `useRetranslate`가 `busy`·문장별 `errors`를 하나만 만들어 문장 표·약 표·메모 칸·뺀 문장·병동 전화 칸이 함께 쓴다. 도는 동안 `busy`이고 Enter 확인, [고치기]·[빼기]·[다시 시도], 메모 저장·줄 추가, [되돌리기], 병동 전화 입력, [인쇄 · QR 만들기]가 모두 막힌다. 이미 도는 중에 다시 시작하면 무시한다. "다시 번역 중" 상태 영역은 화면에 하나만 두고 내용만 바꾼다.
- **MemoPanel**: 메모를 줄 단위 입력으로 보이고 줄 수정·[줄 추가]·[메모 저장]·[메모 되돌리기]를 둔다. 저장하면 바뀐 줄(원래 줄 수를 넘는 새 줄은 비어 있지 않은 것만)마다 `recheck(state, { kind: 'memoLine', … })`를 차례로 적용해, 그 줄을 근거로 쓰는 문장만 "확인 전"으로 돌린다. 재정리(AI)는 하지 않는다. 저장 뒤 포커스는 첫 저장 줄 칸으로 간다.
- **MedTable**: 약 표(약 이름·1회 양·하루 횟수·복용 시점·일수 + 상태)와 처방 원문(`rx.sourceText`, 없으면 "처방 원문이 없습니다")을 나란히 둔다. 행마다 상태 배지와 이유 목록이 있고, 행 키보드는 문장 표와 같다(↑↓ 이동, Enter 확인, Esc 편집 취소). `DATA`가 아닌 빨강 행은 Enter로 확인되지 않는다. [고치기]는 제품명·1회량·단위·횟수·시간 칸·식사·일수·용법 문장 중 값이 바뀐 필드만 `recheck(state, { kind: 'med', index, fields })`로 적용하고, 그 행을 근거로 쓰는 자유 용법 문장의 번역이 지워졌으면 이어서 다시 번역한다. 숫자 칸이 올바르지 않으면 저장하지 않고 오류를 보인다. 약 행은 뺄 수 없다.
- **RemovedList**: 뺀 문장 목록(기본 접힘, "뺀 문장 n개"). 각 항목은 문장과 근거를 보이고 [되돌리기] → `recheck(state, { kind: 'restore', id })`로 표에 다시 넣는다. 되돌린 뒤 포커스는 다음·앞 항목 또는 펼침 버튼으로 간다.
- **병동 전화 칸**: 아래 고정 영역의 [인쇄 · QR 만들기] 옆에 있다. 입력은 `state.input.wardPhone`에 넣고 형식이 맞으면 이 PC에도 기억한다. 값이 비어 있으면 "없음"이고 형식 오류가 아니다. 형식이 틀리면 칸 글자는 그대로 두고 `state`에는 빈 값을 넣어 출력을 잠그며, 남은 조건에는 "병동 전화 없음" 대신 형식 오류 문구를 보인다. 병동 전화를 바꿔도 줄 확인 상태는 그대로다.
- **출력 잠금**: `computeLock(state).outputLocked`가 `false`이고 다시 번역 중이 아닐 때만 [인쇄 · QR 만들기]가 활성이다. 잠겨 있으면 버튼 옆에 "출력하려면" 아래 남은 조건을 `lockReasons` 순서로 보이고 버튼 설명으로 잇는다.

  | 잠금 사유 | 남은 조건 문구 |
  |-----------|----------------|
  | `unconfirmed` | 확인 안 한 줄 n개(빼지 않은 문장 + 약 행 중 확인 전) |
  | `red` | 빨강 n개(`DATA`가 아닌 빨강 사유가 있는 대상 수) |
  | `noWardPhone` | 병동 전화 없음 |
  | `missingTemplate` | 문장 틀 없음(데이터 오류 안내 줄이 함께 나온다) |

  확인을 마친 뒤 무엇이든 고치면 영향받은 줄이 "확인 전"이 되어 다시 잠긴다. 누르면 `goOutput`으로 출력 화면에 넘어간다.

### 출력 화면 진입

`OutputView`는 눈에 보이지 않는 h1 "출력"을 두고 진입 시 거기로 포커스를 옮긴 뒤 `OutputScreen({ state, onBack })`을 그린다. 인쇄 때는 상단 바와 이 h1이 숨는다(`src/output/output.css`). `onBack`은 `backToConfirm`이다. 확인 상태는 `run`에 남아 있어 돌아와도 유지된다.

### e2e

Playwright로 `page.route`가 `/api/organize`·`/api/translate`·`/api/parse-text`를 가로채 `fixtures/api/`·`fixtures/prescriptions/` 응답을 서버 응답 모양으로 돌려준다(`mockApi`: 응답 방식 `ok`·HTTP 상태·`hang`·`abort`, 번역 실패 문장 지정). 접근성은 `@axe-core/playwright`로 WCAG 2.x A·AA 위반 0을 확인한다.

| 파일 | 확인하는 것 |
|------|-------------|
| `e2e/staff/smoke.spec.ts` | 앱 렌더, axe 도우미, `mockApi` 응답 방식 |
| `e2e/staff/input.spec.ts` | 새로고침 뒤 병동 전화·언어 유지, 스캔 PDF 거절, 메모 비었을 때 잠금과 병동 전화 경고, 입력 화면 axe |
| `e2e/staff/processing.spec.ts` | 429·60초 초과 때 입력 유지와 안내·[다시 시도], 정상 응답 때 확인 화면 진입 |
| `e2e/staff/confirm.spec.ts` | 출력 잠금 네 경우, 문장 틀 누락 안내, 모두 확인 → 고치면 다시 잠김, 메모·약 표·[다시 시도]·[빼기]/[되돌리기] |
| `e2e/staff/keyboard.spec.ts` | 마우스 없이 입력 → 출력 화면 진입, 입력·확인 화면 Tab 한 바퀴 동안 모든 포커스 요소의 2px `#0F62FE` 포커스 링 |
| `e2e/flow/output-flow.spec.ts` | 입력 → 처리 → 확인 → 출력 화면 C → [확인으로 돌아가기], 출력 화면 axe, 인쇄 미디어에서 상단 바·도구 줄·QR 패널 숨김 |

전체 흐름 e2e(`e2e/flow/output-flow.spec.ts`)는 처방 없이 진행한다. 처방 mock에 빨강 행이 있어 출력 잠금을 풀 수 없기 때문이다.

## Constraints

- **저장 범위**: 메모·환자 이름·처방은 어디에도 저장하지 않고, 이 PC에는 병동 전화와 마지막 언어만 `localStorage`에 둔다. 저장소 접근이 막히거나 JSON이 깨졌으면 빈 값으로 시작한다. 작성 중인 책자는 새로고침하면 사라지며 `beforeunload` 경고만 있다.
- **화면 범위**: 의료진 PC 화면, 한국어만 지원한다. 모바일 의료진 화면은 범위 밖이다. 출력 화면 C·A4 책자·QR·환자 화면, 판정·처방 파싱·AI 호출은 각각 `src/output`, `src/check`, `src/prescription`, `src/pipeline` 소관이다.
- **`setRx` 제한**: `setRx`는 입력 화면에서만 받아들인다. 처리를 시작한 뒤 늦게 끝난 처방 읽기가 처리에 쓰인 처방과 다른 값으로 바꾸지 못하게 한다.
- **다시 번역 동시성**: 확인 화면의 다시 번역은 한 번에 하나만 돈다. 도는 동안 모든 편집·확인·출력이 막힌다.
- **접근성 기준**: 본문 17px, 포커스 링 2px `primary`가 모든 포커스 대상에 보인다. 확인 표·약 표 줄 목록은 Tab 정지점 하나다.
- **잠금 로직 중복**: 입력 화면의 병동 전화 형식 규칙(`WARD_PHONE_PATTERN`)과 확인 화면의 남은 조건 문구 계산(`lockMessages`)이 `src/check`·`src/output`의 잠금 판정과 같은 기준을 각자 구현하고 있다. 기준이 바뀌면 함께 고쳐야 한다. `DATA` 사유의 틀 ID는 `computeLock`의 사유 문구에서 꺼내므로 그 문구 형식에 기대고 있다.
- **KR Core 파일 크기**: KR Core 파일에는 크기 상한이 없다.
- **일반 오류 문구 재사용**: 처방 글자 읽기 실패와 확인 화면 다시 번역 실패는 처리 화면과 같은 오류 문구(`apiErrorMessage`)를 쓴다. 문구가 처방 읽기·다시 번역 상황에 맞게 구분되지 않는다.
- **교육 키워드**: `education-keywords.ko.json`은 예시 세트 기준 키워드이며 약사 검토 전이다. 추천은 낱말 시작 일치만 하므로 조사가 붙은 변형이나 목록에 없는 표현은 추천되지 않는다.
- **다음 진료 과 목록**: 과 선택 목록은 `ko.json`의 `departments`에 있는 과 코드만 보인다. 과를 더하려면 5개 언어 파일을 함께 고친다.
