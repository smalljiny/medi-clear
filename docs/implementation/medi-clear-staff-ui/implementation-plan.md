# Implementation Plan: medi-clear-staff-ui

## Overview
의료진 PC 화면(PRD FR-01·02·09·10·19)을 만든다. 앱 뼈대(`view` 상태 전환·상단 바·단계 표시·이 PC 기억), 입력 화면 A, 처리 화면, 확인 화면 B를 구현하고, 출력 잠금이 풀린 [인쇄 · QR 만들기]로 출력 화면(`src/output/OutputScreen.tsx`)에 들어가는 데까지 연결한다. 처방 읽기(`src/prescription/`), 판정(`src/check/`), AI 처리 흐름(`src/pipeline/`)은 이미 함수로 있으므로 화면은 그 함수만 부르고 로직을 다시 만들지 않는다. 출력 화면 C는 병렬 토픽 medi-clear-output-patient(#6)가 만들므로, 이 계획은 같은 경로·같은 props의 임시 화면을 두고(#6이 먼저 머지됐으면 연결만), 두 토픽 중 나중에 머지되는 쪽이 맡는 "출력 화면 C 전체 흐름 e2e"를 조건부 마지막 Story로 둔다. e2e 공통 설정은 #6과 문자 그대로 같은 파일·줄로 만든다(부록 A).

## Spec Reference
> Based on: `docs/_local/active/medi-clear-staff-ui/spec.md`

## 코드베이스 사실 (develop, 2026-12-10 확인)

- `src/app/App.tsx`는 foundation 확인용 빈 앱이다(`SampleText` 렌더). `src/app/App.test.tsx`가 `SampleText`의 예문(`lang` 속성 4종)과 `--font-sans`를 검사한다. `docs/specs/medi-clear-foundation.md`는 `src/app/`을 "토큰·글꼴 적용 확인용 빈 앱"으로 적는다. `src/main.tsx`가 `App`을 마운트하고 `src/styles/tokens.css`(`--color-primary` 등 CSS 변수)를 불러온다.
- `src/output/`은 없다.
- `@playwright/test`(^1.65.2)는 devDependencies에 있지만 `scripts/make-prescription-fixtures.ts`(PDF 픽스처 생성)에서만 쓴다. `playwright.config.ts`·`e2e/`·`test:e2e` 스크립트는 없다. `@axe-core/playwright`는 없다.
- Vitest: `vitest.config.ts`가 `src/**/*.test.{ts,tsx}`·`fixtures/**/*.test.ts`(jsdom)와 `scripts/**`·`api/**`(node)만 포함한다. 커버리지 임계 80%(lines·functions·branches·statements), 포함 `src/**/*.{ts,tsx}`·`api/**/*.ts`.
- `tsconfig.json`의 `references`는 `./tsconfig.app.json`·`./tsconfig.node.json`·`./api/tsconfig.json` 세 줄이다. `tsconfig.node.json`은 `vite.config.ts`·`vitest.config.ts`·`scripts/**/*.ts`만 포함한다.
- pipeline: `runPipeline(input: BookletInput, { api?, onProgress? }) → Promise<{ ok: true; state } | { ok: false; error: { kind: ApiErrorKind } }>`. `PipelineProgress` = `organize` | `check` | `translate {done,total}` | `back {done,total}` | `done`. `retrySentence(state, id, { api? }) → Promise<{ state; error? }>`(없는 id·phrase·dose·notNeeded면 호출 없이 같은 state). 정리(`/api/organize`)는 재시도 없음, 번역(`/api/translate`)은 1회 재시도. `ApiErrorKind` = `badRequest | rateLimited | aiFailed | timeout | network`(`src/pipeline/index.ts`에서 export). 호출당 60초(`AI_CALL_TIMEOUT_MS`).
- check: `src/check/index.ts`가 `computeLock(state, phrases = loadPhrases()) → BookletCheck { results, outputLocked, lockReasons, missingTemplates }`, `recheck(state, change) → { state, results }`, `CheckState`(`input`·`sentences`·`removed`·`results`), `ChangeSchema`(`sentence`·`memoLine`·`med`·`remove`·`restore`)를 export한다. 확인(`confirmed: true`)으로 바꾸는 함수는 없다 — 화면이 새 객체로 바꾼다. `lockReasons` 순서는 `unconfirmed`·`red`·`noWardPhone`·`missingTemplate`.
- prescription: `parseKrCore(json) → { ok: true; meds; errors: {index, reason}[]; sourceText } | { ok: false; reason: 'notJson' | 'noMedicationRequest' }`, `extractPdfText(file) → { ok: true; text; pageCount } | { ok: false; reason: 'notTextPdf' | 'unreadable' }`, `parsePrescriptionText(text, source, patientName?) → { ok: true; meds; sourceText; removedCount } | { ok: false; reason: ApiErrorKind }`. `src/prescription/index.ts`는 없으므로 각 파일에서 직접 import한다.
- phrases: `loadPhrases() → { ok: true; data } | { ok: false; errors: PhraseDataIssue[] }`(`error.lang`·`error.path`). 언어 파일은 `src/phrases/load.ts`가 `../data/i18n/<lang>.json`을 default import한다.
- 데이터: `src/data/i18n/*.json`에 `education`(FR-02 15개 코드)과 `departments`(`IM`·`GS`·`OS`·`OG`·`PED`·`NS`·`URO`·`CS`)가 있다. `src/data/education-keywords.ko.json`은 없다.
- 도메인: `BookletInput.nextVisit`은 `{ date(필수, 실재 YYYY-MM-DD), time?(HH:MM), deptCode? }`, `dischargeDate`는 필수 실재 날짜. `Medication`의 고칠 수 있는 필드(`MedFieldsSchema`)는 `productName`·`dose`·`unitCode`·`frequency`·`slots`·`days`·`freeText`.
- 픽스처: `fixtures/api/organize/ex01~10.json`, `fixtures/api/translate/exNN.{forward,back}.json`(`{ items: [{id,text}] }`), `fixtures/api/broken.json`, `fixtures/prescriptions/{sample.pdf, scanned.pdf, parse-text.mock.json}`, `fixtures/examples/exNN/memo.txt`, `fixtures/krcore/*.json`.

## 계획 결정 사항

| ID | 결정 | 근거 |
|----|------|------|
| P-1 (Q-4 확정) | 다음 진료의 날짜가 비었는데 시간이나 과가 있으면 형식 오류로 보고 [책자 만들기]를 잠그며 "다음 진료 날짜를 넣거나 시간·과를 지워 주세요"를 보인다. 날짜·시간·과가 모두 비면 `nextVisit`을 넣지 않는다. 날짜만 있으면 `{ date }`만 넣는다 | `BookletInput.nextVisit.date`가 필수(foundation §3.2). 스펙 Q-4 제안안을 그대로 확정 |
| P-2 | 스펙 §3.1대로 앱 상태는 `{ draft: DraftForm, dismissedCodes, rx, run, error }`(+ `view`)다. `DraftForm`은 입력 칸의 원시 문자열 폼이고, [책자 만들기]를 누를 때 `toBookletInput(draft, rx)`가 `BookletInputSchema`로 검증한 `BookletInput`을 만든다 | 편집 중 값("시간만 있고 날짜 없음" 등)을 담고, 검증은 한 곳에서 한다 |
| P-3 | 추천 키워드는 낱말 시작에서만 맞춘다(앞 글자가 문자열 시작·공백·문장부호일 때). 대상 글자는 메모 전체와 처방 약 행의 `freeText` | «술»이 «수술»·«시술»에 걸려 `NO_ALCOHOL`이 잘못 추천되는 것을 막는다. 데이터 형식은 스펙대로 `코드 → 키워드 목록` |
| P-4 | 의료진이 해제한 추천 코드(`dismissedCodes`)는 앱 상태에 두어 처리 실패로 입력 화면에 돌아와도 유지한다 | 스펙 S1 "해제하면 다시 체크되지 않는다"와 S2 "체크가 그대로" |
| P-5 | [다시 시도]·[고치기] 뒤 `retrySentence`가 도는 동안 확인 화면의 편집 동작([고치기]·[빼기]·[되돌리기]·[다시 시도]·Enter 확인·메모 칸 저장·약 표 저장)을 막고 "다시 번역 중" 표시를 둔다. 결과 `state`로 통째로 바꾼다 | `retrySentence`는 받은 state 전체를 돌려주므로 동시에 다른 수정을 하면 덮어쓴다 |
| P-6 | 약 표 [고치기] 저장 뒤 `recheck(med)`가 돌려준 state에서 `evidence.type === 'prescription' && medIndex === index`이고 `kind === 'free'`이며 `translateState === 'forwardFailed'`인 문장마다 차례로 `retrySentence`를 부른다 | 스펙 §3.4 "자유 용법 문장이 생기거나 바뀌면 `retrySentence`"를 객관적 조건으로 정한다 |
| P-7 | 빨강 약 표 행도 Enter로 확인되지 않는다(문장 줄 규칙과 같게) | FR-09 "빨강은 고치기·빼기만" |
| P-8 | 단계 표시는 입력·확인·출력 3단계이고, 처리 화면에서는 "입력"이 지금 단계다(`aria-current="step"`) | 스펙 §4 "의료진 화면은 3단계 흐름" |
| P-9 | foundation 확인용 `SampleText`와 그 App 테스트를 지운다 | `docs/specs/medi-clear-foundation.md`가 빈 앱으로 둔 확인용 화면이고, 글꼴 import 검사는 `src/app/fonts.test.ts`가 따로 맡는다 |
| P-10 | 확인 화면에서 병동 전화를 고치면 `state.input.wardPhone`을 바꾸고 `usePrefs`에도 저장한다. 문장·행의 확인 상태는 바꾸지 않는다 | 병동 전화는 판정 대상이 아니고 잠금 조건(`noWardPhone`)만 바뀐다 |
| P-11 | e2e는 공통 `playwright.config.ts`(부록 A)의 Vite 개발 서버(5173)에 붙는다. `/api/*`는 `page.route`로 픽스처 응답을 준다. "문장 틀 없음" 잠금은 `**/src/data/i18n/vi.json*` 요청을 가로채 키 하나를 뺀 JSON을 `export default <JSON>` 모듈(`text/javascript`)로 돌려줘 만든다 | 번들 데이터라 실행 중에 바꿀 다른 방법이 없고, 앱 코드에 테스트 전용 분기를 넣지 않는다 |
| P-12 | 60초 초과 e2e는 `page.clock.install()` 후 정리 요청에 응답하지 않고 `page.clock.runFor(60_000)`으로 진행한다 | 실제로 60초를 기다리지 않는다 |
| P-13 | e2e 폴더: 이 토픽의 spec은 `e2e/staff/`, API mock·axe 도우미는 `e2e/staff/support/`, 조건부 전체 흐름 e2e는 `e2e/flow/`. 공통 파일(부록 A)은 문자 그대로 만들고, 거기서 벗어나는 설정은 토픽 전용 파일에 둔다 | #6과 같은 공통 파일을 병렬로 새로 만들므로 나중 머지의 충돌을 없앤다 |

## output-patient(#6) 병렬 판정 규칙

두 Story(2, 14)가 같은 판정을 쓴다. 판정 시점에 아래 두 명령을 실행한다.

```bash
git fetch origin
git ls-tree --name-only origin/develop -- src/output/OutputScreen.tsx
```

- 출력이 `src/output/OutputScreen.tsx`이면 "#6 머지됨"이다(이 토픽은 아직 머지 전이므로 develop에 있는 이 파일은 #6의 것이다).
- 출력이 비었으면 "#6 미머지"다.

## Story List

### [x] Story 1: 공통 e2e 기본 설정과 staff API mock 도우미
- **Type**: infra
- **Goal**: 부록 A의 공통 e2e 파일·줄을 문자 그대로 만들고, `e2e/staff/support/`에 API mock·axe 도우미를 두어 `npm run test:e2e`가 돌게 한다.
- **Tasks**:
  - [x] T1.1 — Add @axe-core/playwright ^4.14.1 and the test:e2e script per Appendix A
    - `devDependencies`에 `"@axe-core/playwright": "^4.14.1"`(알파벳 순서 자리), lockfile 갱신. `@playwright/test` 버전은 바꾸지 않는다
    - `scripts`에 `"test:e2e": "playwright test"`를 `"check:dist"` 줄 바로 다음에 둔다
  - [x] T1.1b — Add Playwright output dirs to .gitignore per Appendix A.3
  - [x] T1.2 — Create playwright.config.ts verbatim from Appendix A
    - 부록 A §1 코드 블록을 한 글자도 바꾸지 않고 쓴다(뷰포트는 `Desktop Chrome` 기본 1280×720을 쓴다)
  - [x] T1.3 — Create tsconfig.e2e.json and add its reference as the last tsconfig.json entry
    - 부록 A §2대로: `tsconfig.node.json` compilerOptions 복사, `tsBuildInfoFile` = `./node_modules/.tmp/tsconfig.e2e.tsbuildinfo`, `lib` = `["ES2023", "DOM"]`, `include` = `["playwright.config.ts", "playwright.preview.config.ts", "e2e/**/*.ts"]`
    - `tsconfig.json` `references`의 `./api/tsconfig.json` 줄 다음 마지막 줄에 `{ "path": "./tsconfig.e2e.json" }`
    - `tsconfig.node.json`은 고치지 않는다
  - [x] T1.4 — Add e2e/staff/support/mockApi.ts serving fixtures/api responses
    - `mockApi(page, { example: 'ex01', organize?: 'ok' | { status: number } | 'hang', ... })`
    - `/api/organize` → `fixtures/api/organize/<ex>.json`. `/api/translate` → 요청 본문 `direction`에 따라 `<ex>.forward.json` 또는 `<ex>.back.json`에서 요청 `items`의 id만 골라 `{ items }`로 응답(묶음이 나뉘어도 맞게)
    - `/api/parse-text` → `fixtures/prescriptions/parse-text.mock.json`
    - 실패 지정: HTTP 상태(예 429)로 응답, `'hang'`이면 응답하지 않음
  - [x] T1.5 — Add e2e/staff/support/axe.ts running AxeBuilder and returning violations
  - [x] T1.6 — Add e2e/staff/smoke.spec.ts loading the app and asserting the page responds
- **Completion Criteria**:
  - [x] `playwright.config.ts`가 부록 A §1 코드 블록과 바이트 단위로 같다
  - [x] `tsconfig.e2e.json`이 부록 A §2 규칙을 따르고, `tsconfig.json` `references`의 마지막 항목이 `{ "path": "./tsconfig.e2e.json" }`이며 `tsconfig.node.json`은 바뀌지 않았다(`git diff --quiet -- tsconfig.node.json`)
  - [x] `package.json`의 `devDependencies`에 `"@axe-core/playwright": "^4.14.1"`, `scripts`의 `"check:dist"` 바로 다음 줄에 `"test:e2e": "playwright test"`가 있고 `@playwright/test`는 `^1.65.2` 그대로다
  - [x] `.gitignore`의 `coverage/` 바로 다음 줄이 `test-results/`, 그다음 줄이 `playwright-report/`다(부록 A.3)
  - [x] `e2e/` 바로 아래에는 `staff/` 외 이 토픽이 만든 파일·폴더가 없다
  - [x] `npx playwright test e2e/staff/smoke.spec.ts`가 통과한다(chromium 미설치면 `npx playwright install chromium` 후)
  - [x] `npm run typecheck`가 `tsconfig.e2e.json`을 포함해 오류 없이 끝난다
  - [x] `npm run lint`가 통과한다
  - [x] `npm run test`(Vitest)가 `e2e/` 파일을 실행 대상에 넣지 않고 기존과 같이 통과한다(커버리지 임계 유지)
- **Done**: 9b253d5bb16af564230c28c8b293ca50fc5efd9f
- **Commit**: `chore(e2e): 공통 Playwright 설정과 의료진 화면 API mock 도우미 추가`
  ```
  output-patient와 같은 공통 Playwright 설정·tsconfig.e2e.json·test:e2e
  스크립트, @axe-core/playwright 개발 의존성(변경표 A-15)을 두고,
  e2e/staff/support/에 fixtures/api 응답을 돌려주는 mock 도우미를 둔다.
  ```

### [x] Story 2: 앱 뼈대 — 화면 전환 상태·상단 바·이 PC 기억·임시 출력 화면
- **Type**: tdd
- **Goal**: `useReducer` 기반 `view` 전환, 상단 바·단계 표시, `usePrefs`, `beforeunload` 경고, 공통 스타일과 출력 화면 자리를 만든다.
- **Tasks**:
  - [x] T2.1 — Add appReducer with view, draft, dismissedCodes, rx, run, error
    - `src/app/state.ts`: `AppState = { view: 'input'|'processing'|'confirm'|'output', draft: DraftForm, dismissedCodes: string[], rx: RxState | null, run: { state: CheckState } | null, error: ApiErrorKind | null }`(스펙 §3.1)
    - `RxState = { source: MedSource, meds: Medication[], errors: KrCoreItemError[], sourceText: string, removedCount: number }`
    - `DraftForm`(P-2): `memo`, `lang`, `checkedCodes`, `dischargeDate`, `patientName`, `nextVisitDate`, `nextVisitTime`, `nextVisitDept`, `allergies`, `procedures`, `wardPhone` — 모두 문자열(체크 코드는 문자열 배열)
    - 액션: `editDraft`, `setRx`, `startProcessing`, `processingFailed(kind)`, `processingDone(state)`, `updateRun(state)`, `goOutput`, `backToConfirm`, `dismissCode`. 모두 새 객체를 돌려준다
  - [x] T2.2 — Add usePrefs storing ward phone and last language in localStorage
    - `src/app/usePrefs.ts`: 키 `mediclear.prefs`, 값 `{ wardPhone?: string, lang?: Lang }`, `useSyncExternalStore`. JSON이 깨졌거나 모양이 다르면 빈 값. `lang`이 `LangSchema` 밖이면 무시
  - [x] T2.3 — Add strings.ko.ts holding all staff-screen Korean text
  - [x] T2.4 — Add TopBar and StepIndicator with aria-current step
    - 흰 상단 바 + 1px `--color-hairline` 구분선, 단계 입력·확인·출력(P-8), 지금 단계 2px `--color-primary` 밑줄
  - [x] T2.5 — Add StatusBadge rendering color plus text for each status
    - 통과·검수 문장·노랑·빨강, 확인한 줄은 ✓. 색만으로 구분하지 않는다
  - [x] T2.6 — Add app.css with 17px body and 2px primary focus ring on all focusables
    - `:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px }`를 `button, input, select, textarea, [tabindex], a`에 적용. 컴포넌트 라이브러리 없이 CSS 변수만(변경표 D-05)
  - [x] T2.7 — Add useBeforeUnload warning when memo or run result exists
  - [x] T2.8 — Create or connect src/output/OutputScreen.tsx per the #6 rule
    - "output-patient(#6) 병렬 판정 규칙"으로 판정한다
    - #6 미머지: `src/output/OutputScreen.tsx`에 props `{ state: CheckState; onBack: () => void }`의 임시 화면을 만든다 — `computeLock(state)`로 잠금이 풀렸는지("출력 잠금 풀림"/"출력 잠금: <남은 조건>") 보이고 [확인으로 돌아가기]가 `onBack`을 부른다. 파일 머리 주석에 "#6 머지 시 #6 컴포넌트로 교체되는 임시 화면"을 적는다
    - #6 머지됨: `git merge origin/develop` 후 임시 화면을 만들지 않고 #6의 `OutputScreen`을 import한다
  - [x] T2.9 — Replace App with the view switch and remove SampleText (P-9)
    - `input`·`processing`·`confirm`은 이 Story에서 제목만 있는 자리 컴포넌트(`src/app/input/InputScreen.tsx`, `src/app/ProcessingScreen.tsx`, `src/app/confirm/ConfirmScreen.tsx`)로 두고 이후 Story가 채운다
    - `src/app/App.test.tsx`를 view 전환 테스트로 바꾸고 `SampleText.tsx`를 지운다
- **Completion Criteria**:
  - [x] `appReducer` 단위 테스트: 각 액션이 입력 상태 객체를 바꾸지 않고(`Object.freeze`한 입력으로 확인) 기대한 `view`를 돌려준다. `processingFailed`는 `draft`·`rx`·`dismissedCodes`를 그대로 두고 `view: 'input'`, `error`에 kind를 담는다
  - [x] `usePrefs` 테스트: `localStorage['mediclear.prefs']`가 `'{broken'`이면 빈 값으로 시작하고 예외가 없다. 저장 뒤 새로 렌더하면 병동 전화·언어가 채워진다. 허용 밖 `lang`은 무시한다
  - [x] `StepIndicator` 테스트: 각 `view`에서 `aria-current="step"`인 항목이 하나이고 처리 중에는 "입력"이다
  - [x] `StatusBadge` 테스트: 네 상태 각각 글자 라벨이 보인다
  - [x] `useBeforeUnload` 테스트: 메모가 비었고 `run`이 없으면 `beforeunload`를 막지 않고, 메모가 있으면 `preventDefault`를 부른다
  - [x] `src/output/OutputScreen.tsx`가 있고 props 타입이 `{ state: CheckState; onBack: () => void }`다. 임시 화면이면 컴포넌트 테스트로 잠김/풀림 표시와 [확인으로 돌아가기] → `onBack` 호출을 확인한다
  - [x] `src/app/SampleText.tsx`가 없고 `grep -rn SampleText src` 결과가 0건이다
  - [x] 기존 `src/app/fonts.test.ts`가 그대로 통과한다(진입점 글꼴 import 보존)
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: 8ab79bac7e1ed314adb4d449487021aab2ca5e52
- **Commit**: `feat(app): 화면 전환 상태·상단 바·이 PC 기억을 갖춘 앱 뼈대 추가`
  ```
  useReducer로 input·processing·confirm·output을 바꾸고, 병동 전화·마지막
  언어만 localStorage에 둔다. 출력 화면 자리는 같은 경로·props의 임시 화면이다.
  foundation 확인용 SampleText를 지운다.
  ```

### [x] Story 3: 교육 추천 키워드 데이터와 추천 판정
- **Type**: tdd
- **Goal**: 메모·처방 용법 글자에서 FR-02 교육 코드를 추천하는 순수 함수를 만든다.
- **Tasks**:
  - [x] T3.1 — Add src/data/education-keywords.ko.json mapping codes to keywords
    - 15개 코드 모두 키를 둔다(키워드가 없으면 빈 배열). 예: `NO_ALCOHOL` → `["술", "음주", "알코올", "금주"]`, `NO_DRIVING` → `["운전"]`, `NO_GRAPEFRUIT` → `["자몽"]`, `GAP_DAIRY` → `["우유", "유제품"]`, `FINISH_ANTIBIOTIC` → `["항생제"]`, `STORE_FRIDGE` → `["냉장"]` 등. 약사 검토 전 예시 세트(스펙 Q-3)
  - [x] T3.2 — Add EDUCATION_GROUPS listing the 15 codes in four PRD groups
    - `src/app/input/educationGroups.ts`: 어떻게 먹나(`SWALLOW_WHOLE`·`WITH_WATER`·`MISSED_DOSE`), 하면 안 되는 것(`NO_ALCOHOL`·`NO_DRIVING`·`NO_GRAPEFRUIT`·`GAP_DAIRY`·`NO_STOP`·`FINISH_ANTIBIOTIC`), 이상하면(`SEEK_CARE_NOW`·`DIZZY_SIT`·`CALL_IF_RASH`), 보관(`STORE_ROOM`·`STORE_FRIDGE`·`AWAY_CHILDREN`)
  - [x] T3.3 — Add recommendCodes matching keywords at word starts (P-3)
    - `src/app/input/recommend.ts`: `recommendCodes(memo, meds, keywords) → string[]`(EDUCATION_GROUPS 순서). 대상 글자 = 메모 + 각 약 행 `freeText`
    - `applyRecommendations(checked, recommended, dismissed) → string[]`: 추천 코드 중 해제 기록에 없는 것만 더하고 기존 체크는 남긴다
- **Completion Criteria**:
  - [x] 데이터 테스트: `education-keywords.ko.json`의 키 집합이 `ko.json` `education` 키 집합과 같고, 모든 키워드가 비지 않은 문자열이다
  - [x] `EDUCATION_GROUPS`의 코드 합집합이 `ko.json` `education` 키 15개와 같고 중복이 없다
  - [x] `recommendCodes('술 X', [], kw)`가 `['NO_ALCOHOL']`을 포함한다
  - [x] `recommendCodes('수술 부위 소독', [], kw)`와 `recommendCodes('시술 후 안정', [], kw)`가 `NO_ALCOHOL`을 포함하지 않는다
  - [x] 약 행 `freeText: '자몽 주스 금지'`만 있어도 `NO_GRAPEFRUIT`가 추천된다
  - [x] `applyRecommendations`: 해제 기록에 있는 추천 코드는 더하지 않고, 입력 배열을 바꾸지 않는다
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: 0d2853c0f92ee229e6effb890367e0375728a50d
- **Commit**: `feat(input): 교육 추천 키워드 목록과 추천 판정 추가`

### [x] Story 4: 책자 정보 검증과 BookletInput 만들기
- **Type**: tdd
- **Goal**: 입력 폼 값으로 [책자 만들기] 잠금 이유·경고를 계산하고 `BookletInput`을 만든다(Q-4 확정 포함).
- **Tasks**:
  - [x] T4.1 — Add validateDraft returning block reasons and warnings
    - `src/app/input/draft.ts`: `validateDraft(draft) → { blockers: string[], warnings: string[] }`
    - 막는 이유: 메모가 공백뿐 → "교육 메모를 입력해 주세요", 퇴원일이 비었거나 실재하지 않음, 다음 진료 날짜 없이 시간·과만 있음 → "다음 진료 날짜를 넣거나 시간·과를 지워 주세요"(P-1), 다음 진료 날짜·시간 형식 오류, 병동 전화가 값이 있는데 `^[0-9-]{9,13}$` 불일치
    - 경고: 병동 전화가 비었음 → "병동 전화가 없으면 인쇄·QR이 잠깁니다"
  - [x] T4.2 — Add toBookletInput building a schema-valid BookletInput
    - `toBookletInput(draft, rx) → { ok: true; input } | { ok: false; blockers }`. 빈 선택 칸은 키를 넣지 않는다. 날짜·시간·과가 모두 비면 `nextVisit` 없음. `meds`는 `rx?.meds ?? []`. 결과를 `BookletInputSchema.safeParse`로 확인
  - [x] T4.3 — Add todayLocal returning local YYYY-MM-DD for the default discharge date
- **Completion Criteria**:
  - [x] 메모 `'  \n '` → blockers에 "교육 메모를 입력해 주세요"
  - [x] 다음 진료 날짜 `''`, 시간 `'10:00'` → blockers에 "다음 진료 날짜를 넣거나 시간·과를 지워 주세요"; 날짜 `''`, 과 `'GS'`도 같다
  - [x] 다음 진료 세 칸 모두 비면 `toBookletInput` 결과에 `nextVisit` 키가 없다
  - [x] 병동 전화 `''` → blockers 없음, warnings에 "병동 전화가 없으면 인쇄·QR이 잠깁니다"; `'02-123'`(6자) → blockers에 형식 오류; `'02-1234-5678'` → 오류·경고 없음
  - [x] 퇴원일 `'2026-02-30'` → blockers에 퇴원일 오류
  - [x] 성공한 `toBookletInput` 결과가 `BookletInputSchema.safeParse`를 통과한다
  - [x] `todayLocal`이 `vi.setSystemTime`으로 고정한 현지 날짜를 돌려준다
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: d2076767e70ae3994cb6acd314116f5f13792933
- **Commit**: `feat(input): 책자 정보 검증과 BookletInput 변환 추가`

### [x] Story 5: 메모 편집기·언어 선택·교육 체크 컴포넌트
- **Type**: tdd
- **Goal**: `MemoEditor`, `LanguageRadio`(문장 틀 완비 ①), `EducationChecklist`(추천·해제 기억)를 만든다.
- **Tasks**:
  - [x] T5.1 — Add MemoEditor with line-number gutter synced to the textarea
    - `src/app/input/MemoEditor.tsx`: `textarea wrap="off"`, 접근성 이름 "교육 메모", 줄 번호 칸 `aria-hidden="true"`, 빈 줄도 센다(1부터, `memo.split('\n').length`줄), textarea `scroll` 시 칸 `scrollTop` 동기화, 커서 줄 번호 강조(`selectionStart` 기준)
  - [x] T5.2 — Add LanguageRadio with a phrase-data error notice for the chosen language
    - en·zh·vi·th 라디오 그룹. 고르면 `loadPhrases()`가 `ok: false`이고 오류 `lang`이 고른 언어나 `ko`면 "<언어> 문장 틀 없음: <path> — 관리자에게 알려 주세요"를 보인다(오류마다 한 줄). 잠그지는 않는다
    - `loadPhrases`는 prop(기본값 실제 함수)으로 받아 테스트에서 바꿔 끼운다
  - [x] T5.3 — Add EducationChecklist with four groups and recommended marks
    - `EDUCATION_GROUPS` 순서, 각 묶음 `fieldset`+`legend`, 문구는 `ko.json` `education` 문장. 추천 코드에 "추천" 표시. 해제하면 `onDismiss(code)`를 부른다(추천 코드일 때)
- **Completion Criteria**:
  - [x] `MemoEditor` 테스트: 메모 `'a\n\nb'`이면 줄 번호 1·2·3이 보이고 줄 번호 칸이 `aria-hidden="true"`다. `getByRole('textbox', { name: '교육 메모' })`가 `wrap="off"`다
  - [x] `LanguageRadio` 테스트: `loadPhrases` mock이 `{ ok: false, errors: [{ lang: 'vi', path: 'education.NO_ALCOHOL', ... }] }`일 때 vi를 고르면 "vi" 데이터 오류 문구가 보이고, en을 고르면 보이지 않는다
  - [x] `EducationChecklist` 테스트: 15개 체크박스가 네 묶음(legend 4개)에 있다. 메모에 «술»이 있으면 `NO_ALCOHOL`이 체크되고 "추천"이 보인다. 해제 뒤 메모를 바꿔(다시 «술» 포함) 다시 렌더해도 체크되지 않는다
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: d06306ed0e38b9fe59d59234175f2bb16d10d0eb
- **Commit**: `feat(input): 줄 번호 메모 편집기·언어 선택·교육 체크 추가`

### [x] Story 6: 처방 탭 3종과 약 표 미리보기
- **Type**: tdd
- **Goal**: `PrescriptionTabs`가 KR Core·PDF·텍스트 입력을 #3 함수로 읽어 약 표 미리보기·실패 목록·거절 문구를 보인다.
- **Tasks**:
  - [x] T6.1 — Add PrescriptionTabs with KR Core, PDF, and text tabs
    - `src/app/input/PrescriptionTabs.tsx`. 탭은 `role="tablist"`·화살표 키 이동
    - KR Core: 끌어 놓기·파일 선택 → `JSON.parse` 후 `parseKrCore`. 실패 → "KR Core 처방 파일이 아닙니다"와 이유(`notJson`·`noMedicationRequest` 각각 문구). 성공 시 `errors`를 "n번째 처방: <이유>" 목록으로
    - PDF: `extractPdfText` → 성공이면 `parsePrescriptionText(text, 'pdf', patientName)`. `notTextPdf` → "전산에서 PDF로 저장해 주세요", `unreadable` → "PDF를 열 수 없습니다"
    - 텍스트: 붙여 넣기 + [읽기] → `parsePrescriptionText(text, 'text', patientName)`
    - `parsePrescriptionText` 실패 문구는 처리 화면과 같은 오류 종류별 문구(`timeout`·`rateLimited`·`network`·그 밖)를 쓴다 — 문구 함수 `apiErrorMessage(kind)`를 `src/app/strings.ko.ts`에 둔다
    - PDF·텍스트 성공 시 "이름·주민번호 n줄을 지우고 보냈습니다"
    - 성공하면 `onRx(RxState)`로 이전 처방을 바꾼다
    - 의존 함수(`parseKrCore`·`extractPdfText`·`parsePrescriptionText`)는 prop 기본값으로 받아 테스트에서 바꿔 끼운다
  - [x] T6.2 — Add MedPreviewTable showing product, dose, frequency, slots, days
- **Completion Criteria**:
  - [x] KR Core 탭 테스트: `fixtures/krcore/single-codeable.json`을 올리면 약 표 미리보기에 행이 보이고 `onRx`가 `source: 'krcore'`로 불린다. `'not json'` 파일이면 "KR Core 처방 파일이 아닙니다"가 보인다
  - [x] PDF 탭 테스트: `extractPdfText` mock이 `{ ok: false, reason: 'notTextPdf' }`면 "전산에서 PDF로 저장해 주세요", `unreadable`이면 "PDF를 열 수 없습니다"가 보이고 `onRx`는 불리지 않는다
  - [x] 텍스트 탭 테스트: `parsePrescriptionText` mock이 `removedCount: 2`로 성공하면 "이름·주민번호 2줄을 지우고 보냈습니다"; `{ ok: false, reason: 'rateLimited' }`면 "잠시 후 다시 시도해 주세요"
  - [x] 두 번째로 처방을 넣으면 `onRx`가 새 값으로 다시 불린다(이전 처방 교체)
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: 084892e3a67be38c8601cb0a51bec77ebcd278d4
- **Commit**: `feat(input): 처방 탭 3종과 약 표 미리보기 추가`

### [x] Story 7: 입력 화면 A 조립과 입력 e2e
- **Type**: tdd
- **Goal**: 입력 화면을 60/40 배치로 조립하고 책자 정보 칸·[책자 만들기] 잠금·이 PC 기억을 연결한다.
- **Tasks**:
  - [x] T7.1 — Add BookletInfoFields for discharge date, name, next visit, allergies, procedures, phone
    - 퇴원일 `type="date"`(기본 `todayLocal()`), 환자 이름(선택, "인쇄 표지에만 씁니다"), 다음 진료 날짜·시간(`type="time"`)·과 `select`(옵션 = `ko.json` `departments`, 빈 옵션 포함), 알레르기, 수술·시술, 병동 전화. 오류 칸에 `aria-invalid`·`aria-describedby`
  - [x] T7.2 — Assemble InputScreen with 60/40 layout and a fixed build button
    - 왼쪽 60% `MemoEditor`, 오른쪽 40% `LanguageRadio`·`EducationChecklist`·`PrescriptionTabs`·`BookletInfoFields`, 아래 고정 [책자 만들기]
    - `validateDraft` blockers가 있으면 버튼 `disabled`와 이유 목록(`aria-describedby`로 연결), warnings는 버튼 옆에 보인다
    - 병동 전화·언어를 `usePrefs`에서 초기값으로 채우고 바뀌면 저장
    - 추천: `recommendCodes`+`applyRecommendations`로 `checkedCodes` 갱신, 해제는 `dismissCode`
  - [x] T7.3 — Wire InputScreen into App and dispatch startProcessing on build
    - 이 Story에서는 `startProcessing`까지 연결하고 `runPipeline` 호출은 Story 8이 붙인다
  - [x] T7.4 — Add e2e/staff/input.spec.ts for prefs persistence, scanned PDF, and axe
    - 병동 전화·언어 입력 → `page.reload()` → 값 유지
    - PDF 탭에 `fixtures/prescriptions/scanned.pdf` → "전산에서 PDF로 저장해 주세요"
    - 빈 메모 → [책자 만들기] 비활성 + 이유 문구, 병동 전화 없음 → 경고 문구, 버튼은 메모만 있으면 활성
    - 입력 화면 axe 검사 위반 0(`e2e/staff/support/axe.ts`)
- **Completion Criteria**:
  - [x] `InputScreen` 컴포넌트 테스트: 메모가 비면 [책자 만들기]가 `disabled`이고 "교육 메모를 입력해 주세요"가 보인다. 메모만 넣고 병동 전화가 비면 버튼은 활성이고 "병동 전화가 없으면 인쇄·QR이 잠깁니다"가 보인다
  - [x] 다음 진료 과 `select`의 옵션 값이 `IM`·`GS`·`OS`·`OG`·`PED`·`NS`·`URO`·`CS`(와 빈 값)이고 라벨은 `ko.json` 과 이름이다
  - [x] 다음 진료 시간만 넣으면 버튼이 `disabled`이고 "다음 진료 날짜를 넣거나 시간·과를 지워 주세요"가 보인다
  - [x] `npx playwright test e2e/staff/input.spec.ts`가 통과한다(새로고침 뒤 병동 전화·언어 유지, 스캔 PDF 거절, axe 위반 0)
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: 185e8209e6362fd15d4d4a1e5162cca07ae7cf6d
- **Commit**: `feat(input): 입력 화면 A 조립과 책자 만들기 잠금 연결`

### [x] Story 8: 처리 화면과 처리 실패 복귀
- **Type**: tdd
- **Goal**: [책자 만들기]로 `runPipeline`을 부르고 단계·완료 문장 수를 보이며, 실패하면 입력을 그대로 둔 채 입력 화면으로 돌아가 오류 문구와 [다시 시도]를 보인다.
- **Tasks**:
  - [x] T8.1 — Add ProcessingScreen showing stage and completed sentence count
    - 단계 표시 정리 → 검사 → 번역 → 역번역(`PipelineProgress.stage` 매핑), `translate`·`back`은 "n/m 문장". 단계 이름 영역 `aria-live="polite"`
  - [x] T8.2 — Add useRunPipeline calling runPipeline with onProgress and dispatching results
    - `toBookletInput` 결과로 `runPipeline(input, { onProgress })`. 성공 → `processingDone(state)`(view `confirm`), 실패 → `processingFailed(kind)`. `runPipeline`은 prop/모듈 주입으로 테스트에서 바꿔 끼운다
  - [x] T8.3 — Show the API error banner with retry on the input screen
    - `apiErrorMessage(kind)`: `timeout` → "60초 안에 응답이 없었습니다", `rateLimited` → "잠시 후 다시 시도해 주세요", `network` → "인터넷 연결을 확인해 주세요", 그 밖 → "책자를 만들지 못했습니다. 다시 시도해 주세요". [다시 시도]는 같은 draft로 다시 처리를 시작한다
  - [x] T8.4 — Add e2e/staff/processing.spec.ts for rate limit and 60s timeout keeping input
    - 메모·교육 체크·텍스트 처방·정보 칸을 채운 뒤 `/api/organize` 429 → 입력 화면 복귀, 모든 값 유지, "잠시 후 다시 시도해 주세요"와 [다시 시도]
    - `page.clock.install()` + 응답 안 함 + `page.clock.runFor(60_000)` → "60초 안에 응답이 없었습니다"(P-12)
    - 정상 mock(ex01) → 확인 화면 자리로 넘어간다
- **Completion Criteria**:
  - [x] `ProcessingScreen` 테스트: `{ stage: 'translate', done: 3, total: 7 }`이면 "번역"과 "3/7"이 보이고 단계 영역에 `aria-live="polite"`가 있다
  - [x] `useRunPipeline` 테스트: 실패 kind 4종(`timeout`·`rateLimited`·`network`·`aiFailed`)마다 입력 화면으로 돌아가 해당 문구가 보이고, 메모·`checkedCodes`·`rx`·정보 칸 값이 처리 전과 같다
  - [x] [다시 시도]를 누르면 `runPipeline`이 같은 `BookletInput`으로 다시 불린다
  - [x] `npx playwright test e2e/staff/processing.spec.ts`가 통과한다
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: 2a41553fbcaae643b9247c37d23f89086436f878
- **Commit**: `feat(app): 처리 단계 표시와 실패 시 입력 유지·다시 시도 추가`

### [x] Story 9: 확인 화면 모델 — 요약·확인·잠금 문구
- **Type**: tdd
- **Goal**: 확인 화면이 쓰는 순수 함수(요약 수, 줄 확인, 메모 원문 표시, 잠금 조건 문구)를 만든다.
- **Tasks**:
  - [x] T9.1 — Add summarize returning confirmed, total, red, and yellow counts
    - `src/app/confirm/model.ts`. m = 빼지 않은 문장 수 + 약 표 행 수, n = 그중 `confirmed`, k·j = 그중 상태 빨강·노랑 수(약 행 상태는 `state.results`의 `med` 결과, `computeLock(state).results` 기준)
  - [x] T9.2 — Add confirmSentence and confirmMed refusing red and forwardFailed rows
    - `confirmSentence(state, id) → { state } | { refused: reason }`: 빨강이거나 `translateState === 'forwardFailed'`면 거절 이유("빨강 줄은 고치거나 빼야 확인할 수 있습니다" 등). 그 밖은 그 문장만 `confirmed: true`인 새 state
    - `confirmMed(state, index)`: 빨강 행 거절(P-7)
  - [x] T9.3 — Add evidenceLabel for memo, checked, and prescription evidence
    - `memo` → "3·4줄: <줄 글자>", `checked` → "체크한 교육", `prescription` → "처방 n행". `memo` 근거인데 문장 `code`가 `input.checkedCodes`에 있으면 "체크한 교육" 표시를 함께 단다
  - [x] T9.4 — Add lockMessages mapping lock reasons to remaining-condition text
    - `unconfirmed` → "확인 안 한 줄 n개", `red` → "빨강 n개", `noWardPhone` → "병동 전화 없음", `missingTemplate` → "문장 틀 없음". `dataErrorLines(check, lang)` → "<언어> 문장 틀 없음: <틀 ID> — 관리자에게 알려 주세요"(`missingTemplates`와 DATA 사유의 틀 ID)
- **Completion Criteria**:
  - [x] `summarize` 테스트: 문장 3개(1개 뺌) + 약 행 2개에서 m = 4다. 빼낸 문장의 빨강은 k에 세지 않는다
  - [x] `confirmSentence`: 빨강 문장 → `refused`이고 state 불변, `forwardFailed` 문장 → `refused`, 노랑 문장 → 그 문장만 `confirmed: true`, 다른 문장과 입력 state는 바뀌지 않는다(`Object.freeze` 입력)
  - [x] `confirmMed`: 빨강 행 거절, 통과 행 확인
  - [x] `lockMessages`가 `lockReasons` 네 값 각각에 위 문구를 돌려주고 n이 실제 수와 같다
  - [x] `evidenceLabel`: 세 근거 종류와 "체크한 교육" 병합 표시 각각
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: 83e7d97effb709db80456282fe6e909cf6313d4d
- **Commit**: `feat(confirm): 확인 화면 요약·줄 확인·잠금 문구 계산 추가`

### [x] Story 10: 확인 표와 키보드 조작·줄 안 고치기
- **Type**: tdd
- **Goal**: `ConfirmTable`이 4열 문장 표, roving tabindex 키보드(↑↓·Enter·Tab·Esc), 줄 안 [고치기]·[빼기]·[다시 시도]를 제공한다.
- **Tasks**:
  - [x] T10.1 — Add ConfirmTable rows ordered by section with four columns
    - 빼지 않은 문장, `SectionSchema` 순서. 열: 메모 원문(`evidenceLabel`) · 정리된 한국어 · 역번역(`phrase`·`dose`는 코드, `forwardFailed`·`backFailed`는 실패 표시) · `StatusBadge`(확인하면 ✓). 빨강·노랑 줄 아래 이유 목록(`reasons[].message`)
  - [x] T10.2 — Implement roving tabindex with arrow, Enter, Tab, and Esc keys
    - 줄 목록 Tab 정지점 하나(`tabIndex` 0은 지금 줄만). ↑↓ 이동, Enter → `confirmSentence` 후 다음 줄, 거절이면 이유를 `aria-live="polite"` 영역에 쓴다. Tab은 지금 줄의 [고치기]·[빼기]·[다시 시도]로. Esc는 편집 취소 후 줄로 포커스 복귀
  - [x] T10.3 — Add inline edit calling recheck then retrySentence for free sentences
    - 편집: 문장 글자, 근거 줄 선택(현재 메모 줄 목록 체크박스). 저장 → `recheck(state, { kind: 'sentence', id, ko, evidenceLines })`, `free`면 이어서 `retrySentence(state, id)`. 그 줄은 "확인 전"
  - [x] T10.4 — Add remove and retry actions with busy lock during retranslation (P-5)
    - [빼기] → `recheck(state, { kind: 'remove', id })`. [다시 시도]는 `forwardFailed`·`backFailed` 줄에만 → `retrySentence`. 다시 번역 중에는 편집 동작과 Enter 확인을 막고 "다시 번역 중"을 보인다. `retrySentence`의 `error`가 있으면 `apiErrorMessage`로 그 줄 아래에 보인다
    - `retrySentence`는 prop 주입(기본 실제 함수)
- **Completion Criteria**:
  - [x] 컴포넌트 테스트(`userEvent.keyboard`): Tab으로 표에 들어가면 첫 줄에 포커스, ↓·↑로 줄 이동, 표 안 `tabIndex=0`인 줄이 항상 하나다
  - [x] 통과 줄에서 Enter → 그 줄 ✓, 포커스가 다음 줄로 간다. 빨강 줄·`forwardFailed` 줄에서 Enter → 확인되지 않고 거절 이유가 `aria-live` 영역에 나온다
  - [x] [고치기] 저장 → `recheck`가 `kind: 'sentence'`로 불리고(실제 함수, 결과 state 반영) `free` 문장이면 `retrySentence` mock이 그 id로 불리며 줄 상태가 "확인 전"이다. Esc는 편집을 취소하고 문장 글자를 바꾸지 않는다
  - [x] [빼기] → 그 줄이 표에서 사라진다. [다시 시도] → `retrySentence` mock이 불리고, 진행 중에는 다른 줄의 [고치기]가 `disabled`다
  - [x] 검수 문장(`phrase`) 줄의 역번역 칸에 코드가 보인다
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: 518d09d4e4e04ce5f03fa020d026eaea66666d1e
- **Commit**: `feat(confirm): 키보드로 다루는 확인 표와 줄 안 고치기·빼기 추가`

### [x] Story 11: 메모 칸·약 표·뺀 문장 목록
- **Type**: tdd
- **Goal**: `MemoPanel`, `MedTable`, `RemovedList`가 각각 `recheck`로 새 state를 만들고 영향받은 줄을 "확인 전"으로 되돌린다.
- **Tasks**:
  - [x] T11.1 — Add MemoPanel saving changed lines via recheck memoLine
    - 메모 줄 수정·추가. 저장하면 바뀐 줄 번호마다 `recheck(state, { kind: 'memoLine', line, text })`를 차례로 적용(새 줄은 끝 번호). 재정리는 하지 않는다
  - [x] T11.2 — Add MedTable with source text, confirm on Enter, and field editing
    - 처방 원문(`rx.sourceText`)을 표 옆에 나란히. 행마다 `StatusBadge`, Enter → `confirmMed`. [고치기] 필드: 제품명·1회량·단위(`units` 키)·횟수·시간 칸·식사(`meals` 키)·일수·용법 문장 → `recheck(state, { kind: 'med', index, fields })`, 이어서 P-6 조건의 문장마다 `retrySentence`(P-5 busy 규칙 공유)
  - [x] T11.3 — Add collapsible RemovedList restoring sentences via recheck restore
- **Completion Criteria**:
  - [x] `MemoPanel` 테스트: 메모 2번째 줄을 고쳐 저장하면 그 줄을 근거로 쓰는 문장이 `confirmed: false`가 되고, 다른 줄 근거 문장의 확인 상태는 그대로다
  - [x] `MedTable` 테스트: 행에서 Enter → ✓, 빨강 행은 확인되지 않음. 1회량을 고쳐 저장하면 그 행과 그 행 근거 문장이 "확인 전"이다. 용법 문장을 고치면 P-6 조건의 문장 id로 `retrySentence` mock이 불린다
  - [x] 처방 원문(`sourceText`)이 약 표 옆에 보인다
  - [x] `RemovedList` 테스트: 접힌 상태가 기본이고, [되돌리기] → 그 문장이 `state.removed`에서 빠지고 표에 다시 나온다
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: 3cc466b2db59e4e21b7ac5953d210a7fd8393b4f
- **Commit**: `feat(confirm): 메모 칸·약 표·뺀 문장 되돌리기 추가`

### [x] Story 12: 확인 화면 B 조립·출력 잠금과 확인 e2e
- **Type**: tdd
- **Goal**: 확인 화면을 조립하고 출력 잠금·남은 조건·데이터 오류 안내를 보이며 [인쇄 · QR 만들기]로 `view: 'output'`에 넘어간다.
- **Tasks**:
  - [x] T12.1 — Assemble ConfirmScreen with sticky summary and data-error banner
    - 상단 고정 "확인 n/m · 빨강 k · 노랑 j"(`summarize`), `missingTemplate`이면 맨 위 `role="alert"`로 `dataErrorLines`. 왼쪽 `MemoPanel`, 가운데 `ConfirmTable`, `MedTable`, `RemovedList`
  - [x] T12.2 — Add ward phone field on the confirm screen updating state and prefs (P-10)
  - [x] T12.3 — Add output button enabled only when computeLock reports unlocked
    - 매 렌더 `computeLock(state)`. 잠겨 있으면 `disabled` + 버튼 옆 `lockMessages` 목록(`aria-describedby`), `missingTemplate`이면 버튼 옆에도 데이터 오류 안내. 누르면 `goOutput`
  - [x] T12.4 — Wire ConfirmScreen and OutputScreen into App
    - `view: 'output'`이면 `<OutputScreen state={run.state} onBack={() => dispatch(backToConfirm)} />`
  - [x] T12.5 — Add e2e/staff/confirm.spec.ts for the four lock cases, edits, and axe
    - 잠금 네 경우 각각 버튼 비활성 + 남은 조건 문구: (1) 한 줄만 확인 안 함 (2) 빨강 1개 — `fixtures/api/organize`·`translate` 응답을 고쳐 R 규칙이 걸리게 한 mock(예 `fixtures/examples/ex01/injected/*` 시나리오와 같은 응답, `e2e/staff/support/mockApi.ts` 옵션으로) (3) 병동 전화 없음 (4) P-11 방식으로 vi 데이터에서 틀 하나를 뺌 → 맨 위와 버튼 옆 데이터 오류 안내
    - 모두 확인 → 버튼 활성 → 한 줄 [고치기] 저장 → 다시 잠김
    - [고치기]·메모 칸 수정·약 표 [고치기]·실패 문장 [다시 시도]·뺀 문장 [되돌리기] 각각 동작
    - 확인 화면 axe 위반 0
- **Completion Criteria**:
  - [x] `ConfirmScreen` 컴포넌트 테스트: 요약 문구가 `summarize` 결과와 같은 "확인 n/m · 빨강 k · 노랑 j" 형식이다
  - [x] 잠금 조건 네 가지 각각(컴포넌트 테스트, `computeLock`에 `loadPhrases` 결과 주입 포함)에서 버튼이 `disabled`이고 해당 문구가 버튼 옆에 있다. 모두 풀리면 버튼이 활성이고 누르면 `OutputScreen`이 렌더된다
  - [x] 확인 완료 뒤 한 줄을 고치면 버튼이 다시 `disabled`다
  - [x] `npx playwright test e2e/staff/confirm.spec.ts`가 통과한다(잠금 네 경우, 수정 동작 다섯 가지, axe 위반 0)
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: a62bed80dd33ded018b84b878d86af4d592b9989
- **Commit**: `feat(confirm): 확인 화면 조립과 출력 잠금·남은 조건 표시`

### [x] Story 13: 키보드만으로 출력 진입까지 e2e와 포커스 링 검사
- **Type**: tdd
- **Goal**: 마우스 없이 입력 → 처리 → 확인 → [인쇄 · QR 만들기] → 출력 화면 진입을 e2e로 확인하고, 모든 포커스 대상의 포커스 링을 검사한다.
- **Tasks**:
  - [x] T13.1 — Add e2e/staff/keyboard.spec.ts driving the whole flow with keyboard only
    - `page.keyboard`만 사용(클릭·`fill` 금지 — 글자 입력은 `keyboard.type`). ex01 메모·mock, 병동 전화 입력, 모든 줄·행 Enter 확인, [인쇄 · QR 만들기] Enter → 출력 화면 제목(임시 화면 또는 #6 화면)이 보인다
  - [x] T13.2 — Add focus-ring assertions while tabbing through input and confirm screens
    - Tab으로 지나가는 모든 요소에서 `getComputedStyle(document.activeElement)`의 `outline-width`가 `2px`, `outline-color`가 `rgb(15, 98, 254)`(`#0F62FE`)인지 확인
  - [x] T13.3 — Fix any keyboard trap or missing focus style found by the specs
- **Completion Criteria**:
  - [x] `npx playwright test e2e/staff/keyboard.spec.ts`가 통과한다(마우스 동작 없이 출력 화면 진입)
  - [x] 포커스 링 검사가 입력·확인 화면의 Tab 순회 전체에서 실패 0건이다
  - [x] `npx playwright test e2e/staff`(이 토픽 e2e 전체)가 통과한다
  - [x] `npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: eb71e29c46c5da9847635ce7c2de54e79137ba86
- **Commit**: `test(e2e): 키보드만으로 출력 진입까지와 포커스 링 검사 추가`

### [x] Story 14: (조건부) #6 출력 화면 연결과 출력 화면 C 전체 흐름 e2e
- **Type**: tdd
- **Goal**: 이 토픽이 #6보다 나중에 머지되는 경우에만, #6의 `OutputScreen`을 연결하고 출력 화면 C까지의 전체 흐름 e2e(axe 포함)를 `e2e/flow/`에 더한다.
- **Tasks**:
  - [x] T14.1 — Decide whether #6 is merged using the parallel rule
    - "output-patient(#6) 병렬 판정 규칙"의 두 명령을 실행한다
    - #6 미머지 → 이 Story를 하지 않는다. 커밋을 건너뛰고(`- **Done**: skipped`) 이 일은 #6이 나중에 머지할 때 #6이 맡는다(스펙 §4). PR 본문 사용자 편집 섹션에 "출력 화면 C 전체 흐름 e2e는 #6 몫"을 적는다
    - #6 머지됨 → T14.2~T14.4를 한다
  - [x] T14.2 — Merge origin/develop and keep #6's OutputScreen on path conflicts
    - `git merge origin/develop`. `src/output/OutputScreen.tsx` 충돌이면 #6 쪽을 남기고(스펙 §4) 임시 화면과 그 테스트를 지운다
    - 공통 e2e 파일(부록 A)은 두 토픽이 같으므로 충돌이 없어야 한다. `package.json`에서 충돌하면 토픽별 줄을 손으로 합친다(부록 A §3)
  - [x] T14.3 — Connect #6's OutputScreen in App with state and onBack props
  - [x] T14.4 — Add e2e/flow/output-flow.spec.ts covering input to output screen C with axe
    - 입력 → 처리 → 확인 → [인쇄 · QR 만들기] → 출력 화면 C(#6 화면의 A4 미리보기·QR 패널이 보임) → [확인으로 돌아가기]. 출력 화면 axe 위반 0
    - mock은 `e2e/staff/support/mockApi.ts`를 import해 쓴다(`e2e/` 바로 아래에 공통 도우미를 만들지 않는다)
- **Completion Criteria**:
  - [x] 판정 명령의 출력과 그에 따른 결정(수행/건너뜀)이 Story 완료 보고에 적혀 있다
  - [x] (수행 시) `src/output/OutputScreen.tsx`가 #6의 파일과 같고(`git diff origin/develop -- src/output/OutputScreen.tsx` 출력 없음) 임시 화면 테스트가 남아 있지 않다
  - [x] (수행 시) `playwright.config.ts`·`tsconfig.e2e.json`이 머지 뒤에도 부록 A와 같다(`git diff origin/develop -- playwright.config.ts tsconfig.e2e.json` 출력 없음)
  - [x] (수행 시) `npx playwright test e2e/flow/output-flow.spec.ts`가 통과한다(axe 위반 0 포함)
  - [x] (수행 시) `npx playwright test`·`npm run test`·`npm run typecheck`·`npm run lint`가 통과한다
- **Done**: 821c77ae40862f65f5104577317b6f0b4cd315fb
- **Commit**: `test(e2e): 출력 화면 연결과 입력부터 출력 화면 C까지 흐름 e2e 추가`

## 위험과 대응

- **#6 머지 시점 경합**: Story 14 판정 뒤 PR이 열려 있는 동안 #6이 먼저 머지될 수 있다. 대응: PR 머지 직전에 판정 규칙을 다시 실행하고, 결과가 "머지됨"으로 바뀌었으면 Story 14를 그때 수행한다.
- **공통 e2e 파일 어긋남**: 부록 A와 한 글자라도 다르면 나중 머지 때 충돌한다. 대응: Story 1 완료 기준이 바이트 단위 일치를 요구하고, 토픽 전용 설정이 필요하면 공통 파일이 아니라 `e2e/staff/` 아래 파일에 둔다. `.gitignore`의 Playwright 출력 폴더 두 줄은 부록 A.3대로 Story 1에서 더한다.
- **P-11 데이터 가로채기**: Vite 개발 서버가 JSON을 JS 모듈로 내주므로 `export default` 모듈로 응답해야 하고, 요청 URL에 쿼리(`?import`·`?t=`)가 붙을 수 있다. 대응: 패턴을 `**/src/data/i18n/vi.json*`로 두고, 막히면 `missingTemplate`의 e2e는 남기되 문구 검사를 컴포넌트 테스트(Story 12, `loadPhrases` 결과 주입)로 보강한 사실을 Story 완료 보고에 적는다.
- **빨강 1개 e2e mock**: 정상 픽스처(ex01)는 빨강이 없을 수 있다. 대응: `fixtures/examples/*/injected/*` 시나리오의 응답(숫자·부정어 누락)을 mock 도우미 옵션으로 덮어 R 규칙을 건다.
- **60초 시계 조작**: `page.clock`이 `AbortController` 타이머를 앞당기지 못하면 timeout e2e가 멈춘다. 대응: Story 8 컴포넌트 테스트가 `timeout` 문구를 이미 검사하므로, e2e는 `network`(`route.abort()`)로 바꾸고 그 사실을 완료 보고에 적는다.
- **추천 키워드 오탐**: 낱말 시작 규칙(P-3)도 «술자리» 같은 합성어는 맞추고 «기술»은 피하지만, 예외가 남을 수 있다. 키워드 목록은 약사 검토 대상(Q-3)이다.
- **커버리지 임계 80%**: 화면 컴포넌트가 늘어 전체 커버리지가 떨어질 수 있다. 각 Story가 `npm run test`(커버리지 포함)를 완료 기준으로 둔다.

## 범위 밖 (스펙 Non-goals)

출력 화면 C·A4 책자·QR·환자 화면(Story 14는 #6 컴포넌트 연결과 e2e만), 판정·처방 파싱·AI 처리 흐름 로직 변경, 모바일·한국어가 아닌 의료진 화면, 작성 중 책자 저장·복구.

## 부록 A. 공통 e2e 기본 설정 (medi-clear-staff-ui·medi-clear-output-patient 동일)

> 두 토픽 계획이 함께 쓰는 기준 내용을 그대로 옮긴다. worktree에서는 이 부록이 유일한 기준이다.

두 토픽이 병렬로 같은 파일을 새로 만든다. 아래 파일·줄을 **문자 그대로 같게** 만들어 나중에 머지하는 쪽의 충돌을 없앤다. 이 내용에서 벗어나는 설정이 필요하면 공통 파일을 고치지 말고 토픽 전용 파일에 둔다.

### A.1 `playwright.config.ts` (새 파일, 두 토픽 동일)

```ts
import { defineConfig, devices } from '@playwright/test'

// 개발 서버(5173) e2e. 프로덕션 빌드(preview)가 필요한 테스트는 e2e/preview/에 두고 playwright.preview.config.ts로 돌린다
export default defineConfig({
  testDir: 'e2e',
  testIgnore: ['preview/**'],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev -- --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
  },
})
```

### A.2 `tsconfig.e2e.json` (새 파일, 두 토픽 동일)

`tsconfig.node.json`의 compilerOptions를 그대로 쓰고 `tsBuildInfoFile`만 `./node_modules/.tmp/tsconfig.e2e.tsbuildinfo`로, `lib`에 `"DOM"`을 더하고(`page.evaluate` 콜백), `include`는 `["playwright.config.ts", "playwright.preview.config.ts", "e2e/**/*.ts"]`. `playwright.preview.config.ts`가 아직 없어도 include 패턴은 그대로 둔다.

`tsconfig.json` `references`에 `{ "path": "./tsconfig.e2e.json" }`를 `./api/tsconfig.json` 줄 **다음 마지막 줄**로 더한다(두 토픽 같은 위치).

### A.3 `package.json` (두 토픽 같은 줄)

- `scripts`에 `"test:e2e": "playwright test"`를 `"check:dist"` 줄 바로 다음에 더한다.
- `devDependencies`에 `"@axe-core/playwright": "^4.14.1"`(알파벳 순서 자리).
- `@playwright/test`는 이미 있다(`^1.65.2`). 버전을 바꾸지 않는다.
- 그 밖의 의존성·스크립트는 토픽마다 다르므로 각자 더한다(이 줄들만 머지 때 손으로 합칠 수 있다).
- `.gitignore`: `coverage/` 줄 바로 다음에 `test-results/`, `playwright-report/` 두 줄을 이 순서로 더한다(두 토픽 같은 줄).

### A.4 폴더 나눔

| 토픽 | e2e 폴더 |
|---|---|
| staff-ui | `e2e/staff/` (API mock 도우미는 `e2e/staff/support/`) |
| output-patient | `e2e/booklet/`, `e2e/patient/`, 프로덕션 빌드 e2e는 `e2e/preview/`, 하네스 페이지·픽스처는 `e2e/booklet/harness/`, `e2e/patient/fixtures/` |
| 나중에 머지하는 쪽의 전체 흐름 e2e | `e2e/flow/` |

공통 도우미를 `e2e/` 바로 아래에 두지 않는다(같은 경로를 두 토픽이 만들지 않게).

### A.5 output-patient 전용

- `playwright.preview.config.ts`: `testDir: 'e2e/preview'`, `vite build && vite preview --port 4173 --strictPort` webServer, baseURL 4173. 공통 `playwright.config.ts`는 고치지 않는다.
- 스크립트 `"test:e2e:preview": "playwright test -c playwright.preview.config.ts"`.
