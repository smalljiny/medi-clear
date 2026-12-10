# Implementation Plan: medi-clear-foundation

## Overview
MediClear의 1단계 기반을 만든다. 빈 저장소에 Vite + React 19 + TypeScript(strict) 프로젝트 뼈대와 검증 게이트(build·typecheck·lint·test + 커버리지 80%)를 세운다. 그 위에 이후 다섯 토픽(검사 엔진·처방 입력·정리·번역·의료진 화면·책자·환자 화면)이 공유하는 것들을 차례로 더한다: 도메인 Zod 스키마, 디자인 토큰과 `tokens.ts`에서 생성한 `tokens.css`, 자체 호스팅 글꼴과 빌드 산출물 검사, 가명 예시 세트 10건, 성분명 사전, 5개 언어 검수 문장 데이터(FR-02·06), 데이터 로더와 조회·채우기 함수(`loadPhrases`·`phraseText`·`lookupIngredient`·`fillDose`). 공개 함수는 스펙 §3.3·§3.4·§3.6의 반환 계약을 그대로 따른다. 잘못된 정적 데이터(구조 위반, 선언된 계약에 없는 키·빠진 키, 기대 자리 표시자 집합 위반, 빈 값)는 `loadPhrases()`의 실행 시 검증이 `{ ok: false, errors }`로만 알리고, 조회·채우기 함수는 예외를 던지지 않는다. 언어 파일은 다른 언어가 아니라 선언된 계약과 언어별로 대조하므로, 한 언어가 깨져도 다른 언어의 판정이 오염되지 않는다. `scripts/` 도구 작업은 `infra` Story로 분리하고, 각 커밋 시점에 그 커밋이 제공하는 명령이 그때 존재하는 산출물로 정상 실행되도록 순서를 정했다. 각 Story는 독립적으로 검증되는 한 커밋 단위다. 검사 규칙 판정, 출력 잠금 계산, 처방 파싱, API 엔드포인트·처리 흐름, 화면, QR, PWA는 다루지 않는다(스펙 §5).

## Spec Reference
> Based on: `docs/_local/active/medi-clear-foundation/spec.md`
>
> 계약 확인용 참고(범위가 아니라 계약 정확도용):
> - `docs/_local/backlog/medi-clear-output-patient/spec.md` §3.8 — `fixed` 키 목록
> - `docs/_local/backlog/medi-clear-staff-ui/spec.md` §3.6 — `departments`
> - `docs/_local/backlog/medi-clear-check-engine/spec.md` §3.8 — 도메인 계약 보완(이미 foundation §3.2에 반영)
> - 원본 스펙 `docs/_local/backlog-split/medi-clear/spec.md` §3.4(EDI 코드만 있을 때 `productName` = `"EDI <코드>"`), §3.7(디자인 토큰 값)
> - PRD `docs/MediClear_PRD_제출.md` FR-02·FR-06·11장, 변경표 `docs/MediClear_PRD_결정_변경표.md` A-07·A-11·A-12·C-05·C-10·D-04·D-05

### 목표 ↔ Story 매핑

| 스펙 목표 | Story |
|-----------|-------|
| F1 프로젝트 뼈대 | Story 1 (이후 모든 Story가 게이트 통과를 유지, Story 12에서 최종 확인) |
| F2 도메인 타입 | Story 2 |
| F3 ① 복용 틀 채우기·irregular·미등재 픽스처 | Story 8(미등재 픽스처·`ingredientUnknown`), Story 12(5개 언어 × 예시 약 채우기) |
| F3 ② 교육 코드 15개 | Story 10 |
| F3 ③ 키 집합·자리 표시자·빈 값·중복 키 | Story 9(검사기), Story 10(배포 전 실데이터 검사), Story 11(실행 시 같은 검사) |
| F3 ④ 예시 세트 성분 전부 사전 등재 | Story 7(예시 세트), Story 8(사전·검사) |
| 스펙 §3.6 실행 시 검증(`loadPhrases`) | Story 11 |
| F4 디자인 토큰·대비·`tokens.css`·글꼴 | Story 3(토큰·대비), Story 4(`tokens.css` 생성·주입), Story 5(글꼴·예문), Story 6(빌드 산출물의 토큰 변수·글꼴 파일 검사) |

### 스펙 모호점 해소 (이 플랜에서 정한 것)

| # | 모호점 | 이 플랜의 결정 |
|---|--------|----------------|
| R1 | `fixed` 키의 구체 이름(output-patient §3.8은 `*`로만 적음) | Story 9 `FIXED_KEYS`·Story 10 T10.2의 키 목록으로 고정한다. 키 비교는 중첩 객체를 점 경로로 펼쳐 한다 |
| R2 | `departments`·`units`·`meals` 코드 목록이 스펙에 없음 | Story 9 `UNIT_CODES`·`MEAL_CODES`·`DEPARTMENT_CODES` 상수(= Story 10 T10.2 목록)로 고정한다. 예시 세트가 쓰는 코드는 모두 포함한다 |
| R3 | `{slots}`·`{slotMeals}`를 언어별로 어떻게 잇는지 | `templates.listSep`(목록 구분자)과 `templates.slotMeal`(`{slot}`·`{meal}` 두 자리)을 더한다. 둘 다 5개 언어 공통 키이므로 F3 ③ 검사 대상이다 |
| R4 | en 단위 이름의 단수·복수 | 스펙 §4가 복수형 규칙을 두지 않으므로 단위 이름은 언어마다 한 형태만 둔다(en은 `tablet(s)` 형). 원어민 검수(Q-1) 대상으로 남긴다 |
| R5 | 사전에 없는 `unitCode`·`mealCode`·`slot`을 받은 `fillDose` | 없는 `unitCode` → `missing`에 `unitCode`, 없는 `mealCode` → `missing`에 `slots`. 스펙의 `missing` 이름 집합(`dose`·`unitCode`·`frequency`·`slots`·`days`)을 넘지 않는다 |
| R6 | 잘못된 정적 데이터를 어떻게 알리나 | 아래 "데이터 오류 계약" 절. 스펙 §3.6대로 `loadPhrases()`의 결과로만 알린다. 조회·채우기 함수는 스펙 반환 유니온만 돌려주고 예외를 던지지 않는다 |
| R7 | 성분명 사전을 누가 로드·검증하나 | `src/phrases/`가 언어 파일과 함께 로드한다. `loadPhrases` 오류 항목의 `lang`은 `"ko"|"en"|"zh"|"vi"|"th"|"ingredients"`이다. 검증은 부분(언어 파일 5개 + 사전 1개)마다 따로 하고 오류는 한 목록으로 모은다 |
| R8 | 성분 조회 규칙(`Medication`에는 EDI 필드가 없음) | 순서: ① `ingredientCode`가 사전의 ATC 키와 같음 → ② `productName`이 `^EDI\s+(\S+)$`이면 잡은 코드를 `aliases.ediCodes`와 문자 그대로 비교(원본 스펙 §3.4) → ③ 그 밖에는 `productName`을 정규화(모든 공백 제거 + NFC)해 `aliases.productNames`(같은 정규화)와 완전 일치. 앞 단계에서 찾으면 뒤 단계는 보지 않는다. EDI 형식인데 코드가 없으면 ③으로 넘어가지 않고 미등재다. 부분 일치는 하지 않는다 |
| R9 | `tokens.css`(스펙 §3.1)를 어떻게 `tokens.ts`의 단일 기준으로 유지하나 | Story 4의 `scripts/gen-tokens-css.ts`가 `tokens.ts`에서 `src/styles/tokens.css`를 생성해 커밋한다. 커밋된 파일이 생성 결과와 다르면 실패하는 테스트로 동기화를 강제한다. 앱 진입점 `src/main.tsx`가 `tokens.css`를 불러와 `:root`에 CSS 변수를 주입한다 |
| R10 | EDI 코드 | 실데이터에는 확인한 코드만 넣고, 확인하지 못하면 빈 배열로 둔다(코드를 지어내지 않는다). EDI 분기는 별도 테스트 사전 픽스처로 검증한다 |
| R11 | 예시 세트 진료과 다양성 검증 | `fixtures/examples/index.json`(`{ id, dept, summary }[]`)에 진료과 코드를 적고 테스트로 검사한다. `memo.txt`에는 넣지 않는다(메모 줄은 검사 엔진 R1 근거로 쓰이므로) |
| R12 | TS 스크립트 실행기(`scripts/*.ts`) | 새 라이브러리를 더하지 않고 Node 내장 타입 제거로 실행한다(`engines.node >= 22.18`, `.nvmrc`). 스크립트가 불러오는 파일은 지울 수 있는 문법만 쓴다(`erasableSyntaxOnly`) |
| R13 | 엔드포인트가 없는 `api/`의 빌드 참조 | Story 1은 `api/tsconfig.json`만 준비하고 루트 `tsconfig.json`의 `references`에는 넣지 않는다(소스 없는 프로젝트를 참조하면 `tsc -b`가 TS18002로 실패). 첫 API 엔트리를 만드는 토픽(#4)이 그때 `references`에 `./api`를 더한다 |
| R14 | 실행 시 검증 범위(스펙 §3.6 "처음 불러올 때 Zod로 한 번 검증") | `loadPhrases()`는 구조(Zod)에 더해 Story 9의 내용 검사도 같은 검증에서 돌린다: 선언된 계약 대비 빠진 키·추가 키, `EXPECTED_PLACEHOLDERS` 일치, 빈 값. 원본 JSON 중복 키는 실행 시 원본 텍스트가 없으므로(번들된 JSON은 이미 파싱됨) 배포 전 테스트(Story 10)에서만 검사한다 |
| R15 | 언어 파일 키 판정의 기준 | 다른 언어(예: ko)를 기준으로 삼지 않는다. 언어마다 **원본 파싱 객체**(Zod가 키를 지우기 전)를 선언된 계약과 대조한다: 최상위 키 = {`meta`,`fixed`,`education`,`units`,`slots`,`meals`,`departments`,`templates`}, `meta` 키 3개, `fixed` 점 경로 = `FIXED_KEYS`, `education` 키 = `EDUCATION_CODES`(15), `units` = `UNIT_CODES`, `slots` = {morning, noon, evening, bedtime}, `meals` = `MEAL_CODES`, `departments` = `DEPARTMENT_CODES`, `templates` = `EXPECTED_PLACEHOLDERS`의 키. 빠진 키·추가 키는 그 언어의 오류(`path` = 점 경로)로만 보고한다. Zod 스키마도 같은 계약으로 정의한다(모양 고정 객체는 `.strict()`, 코드 키 객체는 선언된 코드 enum 키의 정확한 레코드). 같은 `(lang, path)` 오류는 하나로 합친다. 계약과 일치하는 언어는 다른 언어가 깨져도 `valid`에 남는다. 5개 언어가 모두 같은 계약과 일치하면 언어 간 키 집합·틀별 자리 표시자 집합도 서로 같다(F3 ③). Story 10(배포 전)과 Story 11(실행 시)은 같은 `checkLanguageFiles` 판정을 쓴다 |
| R16 | Story 7·10의 변경 범위 확인 방법 | Story 6의 `scripts/tree-snapshot.ts`로 Story 시작 때와 커밋 전에 경로별 **내용** 스냅숏(인덱스 항목 mode·blob 해시, 작업 트리 blob 해시 또는 "없음")을 남기고 비교한다. 대상 경로 = 인덱스의 모든 경로 ∪ 추적·미추적(무시 규칙 밖) 작업 트리 파일. 추가·수정·삭제·이동(삭제 + 추가)과, 상태가 계속 ` M`인 채 내용만 바뀐 경우, 시작 때 있던 상태가 사라진 경우(되돌림)까지 모두 "변경"으로 잡는다. 변경된 경로 중 Story별 허용 목록(데이터·테스트 파일) 밖이 하나라도 있으면 exit 1 |
| R17 | 숫자 출력 규칙(C-05 "아라비아 숫자") | `fillDose`의 숫자 자리(`dose`·`freq`·`days`)는 스키마가 허용하는 모든 값(`dose`: 0보다 큰 유한 수, `frequency`·`days`: 1 이상 정수)을 **ASCII 십진 표기**로 쓴다: 지수 표기 없음, 반올림·자릿수 제한 없음, 천 단위 구분자 없음, 언어별 숫자 치환(태국·한자 숫자) 없음. 값은 JavaScript의 왕복 가능한 최단 표기(`String(n)`)를 기준으로 하고, 지수 표기면 가수의 숫자열을 그대로 옮기며 소수점만 이동해 0을 채운다(예: `1e-7` → `0.0000001`, `1.5e-7` → `0.00000015`, `1e21` → `1000000000000000000000`, `0.1 + 0.2` → `0.30000000000000004`). `Intl.NumberFormat`·`toFixed`·`toLocaleString`은 쓰지 않는다 |

### 데이터 오류 계약 (R6·R14·R15)

공개 함수의 반환형은 스펙 그대로다. 잘못된 정적 데이터는 `loadPhrases()`만 알린다. Story 10의 배포 전 데이터 테스트와 Story 11의 실행 시 검증은 같은 검사 함수(Story 9 `checkLanguageFiles`, Story 8 `validateIngredients`)를 쓴다 — 배포 전 테스트를 통과한 데이터는 실행 시 검증도 통과한다.

| 공개 함수 | 반환 (스펙) | 정적 데이터가 깨졌을 때 |
|-----------|-------------|--------------------------|
| `loadPhrases()` | `{ ok: true, data } \| { ok: false, errors: { lang, path, message }[] }` (§3.6) | `{ ok: false, errors }`. 예외 없음. 깨진 모든 부분(언어 파일·사전)의 오류를 한 목록에 모으고, `lang`과 점 경로 `path`(예: `templates.dose`)로 보고한다 |
| `phraseText(lang, code)` | 문장 \| `undefined` (§3.4) | 그 언어가 깨졌으면 `undefined`. 예외 없음 |
| `lookupIngredient(med)` | `{ found: true, entry } \| { found: false, ingredientUnknown: true, displayName }` (§3.3) | 사전이 깨졌으면 빈 사전으로 보고 `found: false`. 예외 없음 |
| `fillDose(lang, med)` | `{ ok: true, text } \| { ok: false, reason: "missing", missing } \| { ok: false, reason: "irregular" }` (§3.4) | `irregular` 약은 `reason: "irregular"`. 그 밖에는 `{ ok: false, reason: "missing", missing: [] }`(빈 목록). 예외 없음 |

- **호출자 계약**: 호출자는 `loadPhrases()`를 먼저 확인한다. `ok: false`이면 `lookupIngredient`·`fillDose`·`phraseText`를 부르지 않고, 그 실패를 DATA·출력 잠금으로 옮긴다(검사 엔진·의료진 화면 토픽의 책임, 이 토픽 범위 밖). 위 표의 "깨졌을 때" 열은 `loadPhrases()`가 실패한 뒤 계약을 어긴 호출에도 예외가 나지 않게 하는 방어 동작일 뿐이며 호출자가 의미를 두지 않는다.
- **"언어 데이터가 깨짐"과 "성분이 정말 미등재"의 구별**: 이 순서로 생긴다. `lookupIngredient`의 `ingredientUnknown: true`는 `loadPhrases().ok === true`일 때만 "사전에 없는 성분"(검사 엔진 Y4)을 뜻한다.
- 언어 하나가 구조·계약 대조에서 오류를 받으면 그 언어 부분만 깨진 것으로 본다(`valid`에서 빠짐, `phraseText`·`fillDose` 방어 동작 대상). 판정 기준이 다른 언어가 아니라 선언된 계약이므로 다른 언어는 영향을 받지 않는다(R15).
- 오류 항목 타입 `PhraseDataIssue`(`{ lang, path, message }`)는 `loadPhrases` 결과 타입으로만 공개한다. 오류 클래스나 판별 함수는 공개 API에 두지 않는다.

## Story List

### [x] Story 1: 프로젝트 뼈대와 검증 게이트
- **Type**: infra
- **Goal**: 빈 저장소에 Vite·React 19·TypeScript(strict)·Vitest·Testing Library·Biome·Zod 뼈대를 세우고, 엔드포인트 0개 상태에서 `build`·`typecheck`·`lint`·`test`(커버리지 80%) 게이트가 0 오류로 끝나게 한다(F1).
- **Tasks**:
  - [x] T1.1 — Record the Story-start HEAD, .gitignore snapshot and user diff
    - 다른 파일을 건드리기 전에 실행한다. `D=docs/_local/active/medi-clear-foundation`
    - `git rev-parse HEAD` 값을 `$D/validation-notes.md`에 `Story 1 BASE_SHA: <sha>`로 적는다
    - 작업 트리의 `.gitignore`를 그대로 복사한다: `cp .gitignore $D/gitignore.story1-start`
    - 시작 시점 커밋과 작업 트리의 차이(기존 사용자 변경)를 따로 남긴다: `git diff <BASE_SHA> -- .gitignore > $D/gitignore.story1-userdiff`. 이 차이를 읽고 `validation-notes.md`에 요약 한 줄을 적는다(예: `Story 1 .gitignore 사용자 변경: +N줄 -M줄, 내용 요약`). 이 변경은 사용자가 의도한 것으로 보고 그대로 둔다
    - 시작 파일 끝이 개행인지 확인해 적는다(`tail -c 1 $D/gitignore.story1-start | od -An -c`). T1.7의 추가 블록 앞부분이 이 결과로 정해진다
  - [x] T1.2 — Create package.json with dependencies and npm scripts
    - 의존성: `react@19`, `react-dom@19`, `zod`. 개발 의존성: `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`, `@types/node`, `vitest`, `@vitest/coverage-v8`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`, `@biomejs/biome`
    - `"type": "module"`, `"private": true`, `"engines": { "node": ">=22.18" }`, `.nvmrc`(22)
    - 스크립트: `dev`(`vite`), `build`(`tsc -b && vite build`), `typecheck`(`tsc -b`), `lint`(`biome check .`), `test`(`vitest run --coverage`)
    - `package-lock.json` 커밋
  - [x] T1.3 — Add strict TypeScript configs and prepare api/tsconfig.json outside references
    - `tsconfig.json`(references: `./tsconfig.app.json`, `./tsconfig.node.json`만), `tsconfig.app.json`(`src`·`fixtures` 포함, `strict`, `noUncheckedIndexedAccess`, `resolveJsonModule`, `erasableSyntaxOnly`, `jsx: react-jsx`, `noEmit`), `tsconfig.node.json`(`vite.config.ts`·`vitest.config.ts`·`scripts/**/*.ts`, `allowImportingTsExtensions`, `noEmit`)
    - `api/tsconfig.json`: Node 대상, `strict`, `include: ["**/*.ts"]`. 루트 `references`에는 넣지 않는다(R13)
  - [x] T1.4 — Configure Vite, Vitest jsdom environment and 80% coverage thresholds
    - `vitest.config.ts`: `environment: "jsdom"`, `setupFiles: ["src/test/setup.ts"]`(jest-dom 확장), `include`: `src/**/*.test.{ts,tsx}`·`fixtures/**/*.test.ts`·`scripts/**/*.test.ts`, 커버리지 `provider: "v8"`, `include: ["src/**/*.{ts,tsx}"]`, `exclude`: `src/main.tsx`, `src/test/**`, `**/*.test.*`, `thresholds`: lines·functions·branches·statements 모두 80
  - [x] T1.5 — Configure Biome for TS, TSX and JSON
    - `biome.json`: formatter·linter·import 정리 켬, `dist`·`coverage`·`node_modules`·`docs`·`references` 무시
  - [x] T1.6 — Create empty app shell with a smoke test
    - `index.html`, `src/main.tsx`(루트 렌더), `src/app/App.tsx`(제목 한 줄), `src/app/App.test.tsx`(Testing Library로 렌더 확인)
  - [x] T1.7 — Append exactly one rule block to the end of .gitignore
    - 시작 파일 뒤에 아래 블록만 붙인다(시작 파일이 개행으로 끝나지 않으면 블록 앞에 개행 하나를 먼저 붙인다). 기존 내용은 한 글자도 바꾸지 않는다
    - 추가 블록(정확한 바이트):
      ```
      
      # build and test outputs
      node_modules/
      dist/
      coverage/
      *.tsbuildinfo
      ```
      (첫 줄은 빈 줄, 마지막 줄 뒤 개행 1개)
- **Completion Criteria**:
  - [x] `npm ci` 성공
  - [x] 엔드포인트 0개(`api/` 아래 `.ts` 파일 0개) 상태에서 `npm run typecheck` exit 0
  - [x] 엔드포인트 0개 상태에서 `npm run build` exit 0, `dist/index.html` 생성
  - [x] `api/tsconfig.json` 존재, 루트 `tsconfig.json`의 `references`에 `./api` 없음
  - [x] `npm run lint` exit 0
  - [x] `npm test` exit 0, `App.test.tsx` 1개 이상 통과, 커버리지 4개 지표 모두 80% 이상
  - [x] `vitest.config.ts`의 `thresholds`에 lines·functions·branches·statements가 각각 80으로 있다
  - [x] `tsconfig.app.json`에 `"strict": true`
  - [x] `.gitignore` 접두 일치(커밋 전 확인): 시작 파일이 최종 파일의 정확한 앞부분이다 — `N=$(wc -c < $D/gitignore.story1-start); head -c "$N" .gitignore | cmp - $D/gitignore.story1-start` exit 0(순서·중복·사용자 미커밋 줄까지 그대로)
  - [x] `.gitignore` 추가 구간: 시작 파일 뒤의 나머지가 T1.7 블록과 정확히 같다 — `tail -c +$((N+1)) .gitignore | cmp - <(printf '\n# build and test outputs\nnode_modules/\ndist/\ncoverage/\n*.tsbuildinfo\n')` exit 0(시작 파일이 개행으로 끝나지 않았다면 기대 블록 앞에 `\n` 하나를 더한 값과 비교)
  - [x] 기존 사용자 변경 보존: `$D/gitignore.story1-userdiff`가 기록되어 있고 `validation-notes.md`에 요약 줄이 있다. 최종 파일과 `BASE_SHA`의 차이(`git diff <BASE_SHA> -- .gitignore`)는 사용자 변경(userdiff)과 T1.7 블록 추가만으로 이루어진다(위 두 `cmp` 검사가 이를 보장)
- **Done**: 15ad8a9bcd51922afc28e74119fc208c223b3c3e
- **Commit**: `chore(app): 프로젝트 뼈대와 검증 게이트 추가`

### [x] Story 2: 공유 도메인 타입 Zod 스키마
- **Type**: tdd
- **Goal**: 스펙 §3.2의 `Sentence`·`Medication`·`BookletInput`·`CheckResult`·`BookletCheck`(와 `Status`·`Reason`·`RuleId`·`Evidence`)를 Zod 스키마로 정의하고 타입은 `z.infer`로만 만든다(F2).
- **Tasks**:
  - [x] T2.1 — Write failing schema tests with valid and invalid examples
    - 파일: `src/domain/*.test.ts`
    - 스키마마다(5개 + `Reason`·`Evidence`) 유효 예시 1개 이상 통과, 무효 예시 각 1개 이상 거부: 필수 필드 누락, 허용 밖 enum, 범위 밖 숫자
    - 숫자 경계(§3.2): `dose` 0·음수·`Infinity`·`NaN` 거부, 0.5·`1e-7`·`1e21` 허용; `frequency`·`days` 0·1.5 거부·1 허용, 임상 범위 밖 값(`frequency: 6`, `days: 120`)은 **허용**
    - `BookletInput.dischargeDate`: `2026-12-09` 허용, `2026-13-01`·`2026-02-30`·`20261209` 거부. `nextVisit.date` 동일 형식, `time`은 `HH:MM`
    - `Evidence` 3종 판별 유니온, `CheckResult.target` 2종 판별 유니온
    - `RuleId` 16개 값 전부 허용(`R1`~`EXC`), `Y8` 거부
    - `Medication`의 `slotsDefaulted`(선택)·`confirmed`(필수)·`manualFields`(필수 배열), `source` 3종
    - `BookletCheck.lockReasons` 4종, `missingTemplates: string[]`
  - [x] T2.2 — Implement Zod schemas and inferred types in src/domain
    - 파일 구성: `src/domain/common.ts`(`LangSchema`=`en|zh|vi|th`, `StatusSchema`, `RuleIdSchema`, `ReasonSchema`, `SectionSchema`, `SlotSchema`), `sentence.ts`, `medication.ts`(`dose`: 유한한 양수, `frequency`·`days`: 1 이상 정수), `booklet.ts`(`BookletInput`), `check.ts`(`CheckResult`·`BookletCheck`), `index.ts`(재수출)
    - 손으로 쓴 중복 `interface`·`type` 리터럴을 두지 않는다. 모든 타입은 `export type X = z.infer<typeof XSchema>`
  - [x] T2.3 — Add type-level tests that exported types come from z.infer
    - `expectTypeOf<Medication>().toEqualTypeOf<z.infer<typeof MedicationSchema>>()` 등 5개
- **Completion Criteria**:
  - [x] `npx vitest run src/domain` 통과, 스키마별 유효 1개 이상·무효(누락·enum·숫자) 각 1개 이상 케이스 존재
  - [x] 임상 범위 밖 값(`frequency: 6`, `days: 120`)과 `dose: 1e-7`·`1e21`이 `MedicationSchema`를 통과하고 `Infinity`·`NaN`은 거부되는 테스트가 있다
  - [x] `RuleId` 16개 값 허용 테스트가 있다
  - [x] `grep -rnE "^(export )?(interface|type) " src/domain --include=*.ts | grep -v "z.infer" | grep -v ".test.ts"` 결과 0줄
  - [x] `npm run typecheck`·`npm run lint`·`npm test`(커버리지 80% 이상) 통과
- **Done**: 40f64f2cd139d3831b44b3f49aed0ac8ad482c31
- **Commit**: `feat(domain): 공유 도메인 Zod 스키마 추가`

### [x] Story 3: 디자인 토큰과 대비 검사
- **Type**: tdd
- **Goal**: 원본 스펙 §3.7의 토큰을 `src/styles/tokens.ts` 하나에 두고, WCAG 대비 자동 테스트와 토큰 → CSS 변수 변환 함수(`flattenTokens`·`toCssText`)를 만든다(F4 일부, 스펙 §3.7). CSS 파일 생성·주입은 Story 4에서 한다.
- **Tasks**:
  - [x] T3.1 — Write failing tests for contrast ratio and token pairs
    - `src/styles/contrast.test.ts`: `contrastRatio("#FFFFFF", "#000000") === 21`, `#161616`/`#FFFFFF` ≈ 18.1(소수 1자리), 잘못된 hex 입력은 예외
    - `src/styles/tokens.test.ts`: `textPairs` 전부 ≥ 4.5, `nonTextPairs` 전부 ≥ 3.0, 굵기 토큰 전부 ≥ 400, 모서리 0px(버튼·입력칸·카드)·2px(배지), 포커스 링 2px, `textPairs`에 `#F1C21B` 글자색 쌍 0개
  - [x] T3.2 — Implement WCAG relative luminance contrast function
    - `src/styles/contrast.ts`: `contrastRatio(fg, bg): number`
  - [x] T3.3 — Define tokens.ts with values from parent spec §3.7
    - 색: `canvas #FFFFFF`, `surface1 #F4F4F4`, `ink #161616`, `inkMuted #525252`, `hairline #E0E0E0`, `controlBorder #8D8D8D`, `primary #0F62FE`, `onPrimary #FFFFFF`, `primaryPressed #002D9C`, 상태 red(`#A2191F`/`#FFF1F1`/테두리 `#DA1E28`/위험 채움 `#DA1E28`), yellow(`#684E00`/`#FCF4D6`/테두리 `#F1C21B`), pass(`#0E6027`/`#DEFBE6`/테두리 `#24A148`), phrase(`#0043CE`/`#EDF5FF`)
    - 글꼴 스택: `"IBM Plex Sans", "IBM Plex Sans KR", "IBM Plex Sans Thai", "Noto Sans SC", sans-serif`, mono `"IBM Plex Mono", monospace`
    - 글자 크기: staff body 17px/1.5, patient body 18px/1.5, card-title 24px, subhead 20px, print body 12pt, print title 16pt. 굵기 regular 400·emphasis 600
    - 간격 4·8·12·16·24·32·48px, 버튼 안쪽 12px 16px, 터치 대상 44px, 포커스 링 2px
    - `textPairs`: ink/canvas, ink/surface1, inkMuted/canvas, inkMuted/surface1, onPrimary/primary, onPrimary/primaryPressed, primary/canvas(링크), 상태 4종 글자/배경, onPrimary/위험 채움 `#DA1E28`
    - `nonTextPairs`: controlBorder/canvas, controlBorder/surface1, primary(포커스 링)/canvas, primary(포커스 링)/surface1
    - `tokens.ts`는 다른 모듈을 import하지 않는다(Story 4 생성 스크립트가 Node로 직접 불러오므로, R12)
  - [x] T3.4 — Write failing tests for flattenTokens and toCssText
    - `src/styles/cssText.test.ts`: `flattenTokens(tokens)` → `[이름, 값][]`, 이름 규칙 예 `colors.primary` → `--color-primary`, `focusRing.width` → `--focus-ring-width`, 이름 중복 0; `toCssText(tokens)` → `:root {` 블록, 토큰마다 한 줄 `--<name>: <value>;`, 줄 수 = `flattenTokens` 길이
  - [x] T3.5 — Implement flattenTokens and toCssText without imports
    - `src/styles/cssText.ts`(import 없음, R12)
- **Completion Criteria**:
  - [x] `npx vitest run src/styles` 통과: `textPairs` 전부 ≥ 4.5:1, `nonTextPairs` 전부 ≥ 3:1
  - [x] `toCssText` 출력의 변수 이름·값이 `flattenTokens`와 1:1이다(테스트)
  - [x] `src/styles/tokens.ts`·`src/styles/cssText.ts`에 `import` 문 0개(`grep -c "^import" src/styles/tokens.ts src/styles/cssText.ts` 모두 0)
  - [x] 색 hex 값이 `tokens.ts` 밖 `src/` 코드에 없다: `grep -rniE "#[0-9a-f]{6}" src --include=*.ts --include=*.tsx | grep -v "src/styles/tokens.ts" | grep -v ".test."` 결과 0줄
  - [x] `npm run typecheck`·`npm run lint`·`npm test`(커버리지 80% 이상) 통과
- **Done**: 5187984ceeeedaade900e57ef74db952b0a35385
- **Commit**: `feat(styles): 디자인 토큰과 대비 검사 추가`

### [x] Story 4: tokens.css 생성 스크립트와 앱 주입
- **Type**: infra
- **Goal**: `scripts/gen-tokens-css.ts`(`npm run tokens:css`)로 Story 3의 `tokens.ts`에서 `src/styles/tokens.css`를 생성해 커밋하고, 앱 진입점이 이를 불러와 `:root`에 CSS 변수를 주입하며, 커밋된 파일이 생성 결과와 어긋나면 테스트가 실패하게 한다(스펙 §3.1, F4, R9).
- **Tasks**:
  - [x] T4.1 — Add an entry-file import parser for tests
    - `src/test/entryImports.ts`: `parseSideEffectImports(text): string[]` — `import "<spec>"`·`import '<spec>'` 문을 뽑는다. 주석(`//`·`/* */`) 안의 import는 무시
    - `src/test/entryImports.test.ts`: 큰따옴표·작은따옴표, 주석 처리된 import 무시, 일반 `import x from` 문 제외 각 1케이스
  - [x] T4.2 — Add the gen-tokens-css script and tokens:css npm script
    - `scripts/gen-tokens-css.ts`: `../src/styles/tokens.ts`·`../src/styles/cssText.ts`를 `.ts` 확장자로 불러와 `toCssText(tokens)`를 `src/styles/tokens.css`에 쓴다. 첫 줄에 생성 파일 주석(`npm run tokens:css`로 다시 만든다. 손으로 고치지 않는다)
    - `package.json` 스크립트 `tokens:css`(`node scripts/gen-tokens-css.ts`)
    - `biome.json`에서 `src/styles/tokens.css` 무시(생성 파일)
  - [x] T4.3 — Generate tokens.css and import it in main.tsx
    - `npm run tokens:css` 실행 결과를 커밋. `src/main.tsx`에 `import "./styles/tokens.css"`
  - [x] T4.4 — Add sync tests between tokens.ts, tokens.css and the entry file
    - `src/styles/tokens.css.test.ts`:
      - 커밋된 `src/styles/tokens.css` 텍스트(`fs.readFileSync`)에서 생성 주석을 뺀 본문 === `toCssText(tokens)` — 다르면 실패
      - `tokens.css`를 파싱한 `{ 변수 이름 → 값 }`과 `flattenTokens(tokens)`가 양방향으로 같다(이름 집합 일치, 이름마다 값 일치)
      - `parseSideEffectImports(src/main.tsx)`에 `./styles/tokens.css`가 있다
- **Completion Criteria**:
  - [x] `npm run tokens:css` exit 0, 실행 후 `git diff --exit-code src/styles/tokens.css` exit 0(커밋된 파일이 생성 결과와 같음)
  - [x] `npx vitest run src/styles src/test` 통과: `tokens.ts`의 모든 토큰 이름·값 = `tokens.css`의 CSS 변수 이름·값(양방향), 진입점이 `./styles/tokens.css`를 import
  - [x] `tokens.ts`의 값 하나를 바꾸고 `tokens:css`를 다시 돌리지 않으면 동기화 테스트가 실패한다(수동 1회 확인 후 되돌림, 결과를 `validation-notes.md`에 한 줄)
  - [x] `npm run build` exit 0, 빌드된 CSS에 `--color-primary`가 있다(`grep -l -- "--color-primary" dist/assets/*.css` 1개 이상)
  - [x] `npm run typecheck`·`npm run lint`·`npm test`(커버리지 80% 이상) 통과
- **Done**: ecccba1725f68edd26fe67f71034f357ea54affc
- **Commit**: `chore(styles): tokens.css 생성 스크립트 추가`

### [x] Story 5: 다국어 글꼴 자체 호스팅과 예문 렌더링
- **Type**: tdd
- **Goal**: 앱 진입점이 `@fontsource` 5개 패키지의 굵기 400·600만 불러오고, 베트남어 성조 조합(`ữ ặ ỗ ẫ`)을 포함한 ko·zh·vi·th 예문을 렌더링하는 컴포넌트 테스트를 통과시킨다(F4, Q-4). 빌드 산출물 글꼴 검사는 Story 6에서 한다.
- **Tasks**:
  - [x] T5.1 — Install the five @fontsource packages
    - `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-sans-kr`, `@fontsource/ibm-plex-sans-thai`, `@fontsource/ibm-plex-mono`, `@fontsource/noto-sans-sc`
  - [x] T5.2 — Write failing test parsing font imports in the real entry file
    - `src/app/fonts.test.ts`: `parseSideEffectImports(src/main.tsx 텍스트)`(Story 4) 중 `@fontsource/`로 시작하는 것의 집합이 정확히 `{ibm-plex-sans, ibm-plex-sans-kr, ibm-plex-sans-thai, ibm-plex-mono, noto-sans-sc} × {400.css, 600.css}` 10개와 같다(누락·다른 굵기·`index.css` 모두 실패). 별도 상수 목록을 두지 않는다
  - [x] T5.3 — Write failing component test rendering ko, zh, vi and th samples
    - `src/app/App.test.tsx`: `App`을 렌더하면 `lang="ko"`·`"zh"`·`"vi"`·`"th"` 요소가 각각 1개, 예문이 보이고, 루트 요소가 `font-family: var(--font-sans)`를 쓴다
    - 예문: ko `하루 3번 식후에 드세요`, zh `每日三次，饭后服用`, vi `Mỗi lần 1 viên, ngày 3 lần. Giữ thuốc nơi khô ráo — ữ ặ ỗ ẫ`, th `วันละ 3 ครั้ง หลังอาหาร`
    - vi 요소의 텍스트(NFC 정규화)에 `ữ`·`ặ`·`ỗ`·`ẫ` 네 글자가 각각 들어 있는지 검사
  - [x] T5.4 — Import fonts in main.tsx and render the language sample block
    - `src/main.tsx`에 10개 `import "@fontsource/<pkg>/<weight>.css"`를 직접 둔다
    - `src/app/App.tsx`: 루트 `font-family: var(--font-sans)` + `SampleText`(언어별 `lang` 속성 예문 4줄, T5.3 문구 그대로)
    - `vite.config.ts`: `build.assetsInlineLimit`를 `.woff2`는 인라인하지 않는 함수로 설정(Story 6 산출물 검사가 파일을 찾을 수 있게)
  - [x] T5.5 — Check Vietnamese diacritics visually and record the result for Q-4
    - `npm run dev`로 vi 예문의 `ữ ặ ỗ ẫ`를 육안으로 1회 확인한다(성조 부호가 겹치거나 빠지지 않는지)
    - `docs/_local/active/medi-clear-foundation/validation-notes.md`에 한 줄로 적는다: `Q-4 vi 성조(ữ ặ ỗ ẫ): <정상|문제: 설명> — <YYYY-MM-DD>, <브라우저와 버전>`
- **Completion Criteria**:
  - [x] `npx vitest run src/app` 통과: 진입점 `src/main.tsx`의 실제 `@fontsource` import 집합 = 5개 패키지 × 400·600(10개), 다른 굵기 0
  - [x] ko·zh·vi·th 예문 4개 렌더 테스트 통과, vi 예문에 `ữ`·`ặ`·`ỗ`·`ẫ`가 렌더된다(테스트)
  - [x] `validation-notes.md`에 `Q-4 vi 성조(ữ ặ ỗ ẫ):`로 시작하고 결과·날짜·브라우저가 채워진 줄이 있다
  - [x] `npm run build` exit 0이고 `dist/assets`에 `.woff2` 파일이 있다(`ls dist/assets/*.woff2 | wc -l` ≥ 10)
  - [x] `npm run tokens:css` 후 `git diff --exit-code src/styles/tokens.css` exit 0(Story 4 명령이 계속 동작)
  - [x] `npm run typecheck`·`npm run lint`·`npm test`(커버리지 80% 이상) 통과
- **Done**: eae798f57402a1dfd11154972f09e5af77dbefef
- **Commit**: `feat(app): 다국어 글꼴 자체 호스팅 추가`

### [x] Story 6: 빌드 산출물·변경 범위 검사 스크립트
- **Type**: infra
- **Goal**: 두 검사 도구를 만든다. ① `npm run check:dist`가 빌드 결과(`dist/assets`)에서 모든 토큰 CSS 변수가 `tokens.ts`와 같은 값으로 있는지, 5개 글꼴 패키지 × 굵기 400·600의 `.woff2`가 있고 다른 굵기가 없는지 확인한다(F4). ② `scripts/tree-snapshot.ts`가 경로별 내용 스냅숏을 저장·비교해 허용 목록 밖 변경을 검출한다(R16, Story 7·10의 변경 범위 검사). 검사 대상 산출물(Story 4 `tokens.css`, Story 5 글꼴)이 모두 있는 시점에 추가한다.
- **Tasks**:
  - [x] T6.1 — Write failing tests for dist check helpers
    - `scripts/checkDistLib.test.ts`:
      - `compareCssVariables(cssText, expected)`: 일치 → 차이 0, 이름 누락·값 차이 각 보고, 정규화(소문자, 공백 제거, `#abc` → `#aabbcc`) 후 비교
      - `classifyFontFiles(names)`: 파일 이름을 가장 긴 패키지 이름 접두사(`ibm-plex-sans-thai` > `ibm-plex-sans-kr` > `ibm-plex-sans`)로 분류하고 `-(\d{3})-normal`에서 굵기를 읽는다. 정상·패키지 누락·굵기 300 포함·접두사 겹침 각 1케이스. 픽스처 이름은 Story 5 빌드의 실제 산출물 이름에서 가져온다
  - [x] T6.2 — Implement checkDistLib and the check-dist script
    - `scripts/checkDistLib.ts`: `compareCssVariables`, `classifyFontFiles`, `checkFonts(classified)`(5개 패키지 × {400, 600} 각각 ≥ 1, 다른 굵기 0)
    - `scripts/check-dist.ts`: `dist/assets/*.css`를 모두 읽어 `flattenTokens(tokens)`와 비교하고, `dist/assets/*.woff2` 이름으로 글꼴을 검사한다. 문제가 있으면 목록을 출력하고 exit 1, 없으면 exit 0. `dist/`가 없으면 "먼저 `npm run build`" 메시지와 exit 1
    - `package.json` 스크립트 `check:dist`(`node scripts/check-dist.ts`)
  - [x] T6.3 — Write failing tests for content snapshot diffing with worked examples
    - `scripts/treeSnapshotLib.test.ts`. 스냅숏 = `{ [path]: { index: "<mode> <blob>" | null, worktree: "<blob>" | null } }`
    - `diffSnapshots(start, end)` → `{ path, kind: "added" | "modified" | "deleted" }[]`(인덱스 값이나 작업 트리 값 중 하나라도 다르면 변경)
    - 사례(모두 테스트):
      - 추가: 시작에 없고 끝에 미추적 파일 → `added`
      - 수정: 추적 파일 작업 트리 해시 변경 → `modified`
      - 삭제: 끝에 작업 트리 `null` → `deleted`(인덱스에서도 빠지면 경로 자체가 없어짐 → `deleted`)
      - 이동: 경로 A 삭제 + 경로 B 추가 → A `deleted`, B `added`
      - **상태 유지 내용 변경(검증 예 1)**: 시작 때 이미 ` M`이던 `docs/design/DESIGN.md`가 끝에도 ` M`이지만 작업 트리 해시가 다름 → `modified`(상태 줄 비교로는 놓치는 경우)
      - **상태 줄 사라짐(검증 예 2)**: 시작 때 ` M`이던 `.gitignore`를 HEAD 내용으로 되돌려 끝에는 `git status`에 나오지 않음 → 작업 트리 해시가 바뀌었으므로 `modified`
      - 스테이징만 변경: 작업 트리 같고 인덱스 blob 다름 → `modified`
      - 변경 없음 → 빈 목록
    - `disallowed(changes, allowRegex)`: 허용 정규식에 맞지 않는 변경만 돌려준다
    - `gitBlobHash(buffer)`: `git hash-object` 결과와 같은 SHA-1(`"blob <len>\0" + 내용`) — 알려진 값 1케이스(빈 파일 `e69de29bb2d1d6434b8b29ae775ad8c2e48c5391`)
  - [x] T6.4 — Implement treeSnapshotLib and the tree-snapshot CLI
    - `scripts/treeSnapshotLib.ts`: `gitBlobHash`, `diffSnapshots`, `disallowed`
    - `scripts/tree-snapshot.ts`:
      - `save <out.json>`: 대상 경로 = `git ls-files -s -z`의 인덱스 경로 ∪ `git ls-files -co --exclude-standard -z`의 경로. 경로마다 인덱스 `mode blob`(없으면 `null`)과 작업 트리 파일 blob 해시(없으면 `null`)를 저장
      - `diff <start.json> <end.json> --allow <regex>`: 변경 목록 전체를 `kind path`로 출력하고, 허용 밖 변경이 있으면 그 목록을 따로 출력하고 exit 1, 없으면 exit 0
    - 스냅숏 파일은 `docs/_local/active/medi-clear-foundation/`(무시 경로)에 저장한다
- **Completion Criteria**:
  - [x] `npx vitest run scripts` 통과 — `diffSnapshots` 사례에 "상태가 계속 ` M`인 채 내용만 바뀐 파일"과 "시작 때 있던 상태 줄이 사라진 파일"이 모두 `modified`로 잡히는 검증 예가 포함된다
  - [x] `npm run build && npm run check:dist` exit 0 — 빌드된 CSS에 모든 토큰 변수가 같은 값으로 있고, 5개 패키지 × 400·600 `.woff2`가 각각 1개 이상, 다른 굵기 0
  - [x] `rm -rf dist && npm run check:dist`가 exit 1(빌드 없음 안내)
  - [x] 수동 확인 1회(결과를 `validation-notes.md`에 한 줄): `node scripts/tree-snapshot.ts save $D/t1.json` → 아무 파일 변경 없이 다시 `save $D/t2.json` → `diff $D/t1.json $D/t2.json --allow '^$'` exit 0; 임의의 추적 파일에 공백 한 칸 추가 후 `save $D/t3.json` → `diff $D/t1.json $D/t3.json --allow '^$'` exit 1, 되돌린다
  - [x] `npm run tokens:css` 후 `git diff --exit-code src/styles/tokens.css` exit 0
  - [x] `npm run typecheck`·`npm run lint`·`npm test`(커버리지 80% 이상) 통과
- **Done**: ee514c48ee5da45eba60ab896b33d8dd0d758e31
- **Commit**: `chore(app): 빌드 산출물·변경 범위 검사 스크립트 추가`

### [x] Story 7: 가명 예시 세트 10건
- **Type**: config
- **Goal**: 이후 토픽의 검증 기준이 되는 가명 퇴원 메모·약 표 10건(데이터 산출물)을 만들고, Story 2의 `MedicationSchema`로 스키마 적합성·처방 유형 다양성·개인정보 부재를 데이터 검증 테스트로 고정한다(스펙 §3.8, F3 ④ 전제). 새 실행 소스 동작은 없다.
- **Tasks**:
  - [x] T7.1 — Save the Story-start content snapshot
    - `node scripts/tree-snapshot.ts save docs/_local/active/medi-clear-foundation/tree.story7-start.json` (R16)
  - [x] T7.2 — Add data validation tests for the example set
    - 파일: `fixtures/examples/examples.test.ts`
    - `ex01`~`ex10` 10개 폴더 각각에 `memo.txt`(비어 있지 않음)·`meds.json` 존재
    - `meds.json`이 `z.array(MedicationSchema).min(1)` 통과, 모든 약 `source === "text"`
    - 다양성: `irregular: false`인 약의 `frequency` 값 집합 ⊇ {1, 2, 3, 4}; 칸마다 `mealCode`가 다른 약 ≥ 1; `irregular: true`(+ `freeText` 비어 있지 않음) 약 ≥ 1; 모든 칸에 `mealCode`가 없는 약 ≥ 1
    - 메모: 금지 표현(`/금지|하지 마|마시지 마|피하세요/`)이 든 메모 ≥ 1, 기간 숫자(`/\d+\s*(일|주)/`)가 든 메모 ≥ 1
    - 개인정보: 모든 메모에 주민등록번호 형식(`/\d{6}-\d{7}/`)·`성명`·`등록번호`·`환자명` 0건
    - `fixtures/examples/index.json`: 10개 항목 `{ id, dept, summary }`, `id` 집합 = 폴더 집합, 서로 다른 `dept` ≥ 4
  - [x] T7.3 — Author ten pseudonymous memo.txt and meds.json fixtures
    - 진료과·처방 유형을 섞는다. 하루 1~4회, 아침 식전 + 저녁 식후 같은 칸별 식사 조건, 필요시 약(`irregular: true`), 식사 조건 없는 약(예: 아침·자기 전만)
    - 성분이 하나인 국내 흔한 제품만 쓴다(복합제 제외). `productName`은 제품명으로 적는다(`"EDI <코드>"` 형식은 쓰지 않음 — `source: "text"`). 단위·식사·진료과 코드는 Story 10 T10.2 목록(`TAB`·`CAP`·`PACK`·`ML` / `BEFORE_MEAL`·`WITH_MEAL`·`AFTER_MEAL`·`EMPTY_STOMACH` / `IM`·`GS`·`OS`·`OG`·`PED`·`NS`·`URO`·`CS`)에서 고른다
    - `confirmed: false`, `manualFields: []`, `ingredientCode`는 일부 약에만 넣는다(ATC 조회와 제품명 조회 경로를 모두 쓰게)
    - 이름·등록번호·실제 환자 정보 없음
  - [x] T7.4 — Add index.json listing id, department code and summary
- **Completion Criteria**:
  - [x] `npx vitest run fixtures/examples` 통과
  - [x] `ls -d fixtures/examples/ex*/ | wc -l` = 10
  - [x] 테스트가 frequency {1,2,3,4} 포함·칸별 식사 조건 약 ≥ 1·irregular 약 ≥ 1·식사 조건 없는 약 ≥ 1·금지 표현 메모 ≥ 1·기간 숫자 메모 ≥ 1·서로 다른 진료과 ≥ 4를 각각 검사한다
  - [x] 주민등록번호 형식·`성명`·`등록번호`·`환자명` 검출 0건 테스트 통과
  - [x] 변경 범위(커밋 전, 내용 비교): `node scripts/tree-snapshot.ts save $D/tree.story7-end.json` 후 `node scripts/tree-snapshot.ts diff $D/tree.story7-start.json $D/tree.story7-end.json --allow '^fixtures/examples/(ex(0[1-9]|10)/(memo\.txt|meds\.json)|index\.json|examples\.test\.ts)$'` exit 0. 허용 목록은 예시 데이터와 그 테스트 파일뿐이다. 이 비교는 `src/`·`scripts/`·설정 파일의 추가·수정·삭제·이동을 모두 잡고, 시작 때 이미 ` M`이던 파일(예: `docs/design/DESIGN.md`가 미추적·수정 상태로 남아 있는 경우)의 내용이 바뀌거나 그 상태 줄이 사라져도(되돌림) 허용 밖 변경으로 exit 1이 된다(Story 6 검증 예 1·2)
  - [x] `npm run typecheck`·`npm run lint`·`npm test`(커버리지 80% 이상) 통과
- **Done**: 9b96e42ba351b6dd420eaa3469e339b758f93ae5
- **Commit**: `test(fixtures): 가명 예시 세트 10건 추가`

### [x] Story 8: 성분명 사전과 성분 조회
- **Type**: tdd
- **Goal**: 예시 세트 10건의 성분 전부를 담은 ATC 키 성분명 사전과 `lookupIngredient(med)`를 R8 조회 규칙(ATC → `"EDI <코드>"` → 정규화 제품명)으로 만들고, 미등재 제품 픽스처로 `ingredientUnknown: true`를 확인한다. 반환은 스펙 §3.3의 유니온만 쓰고 예외를 던지지 않는다(FR-06, F3 ①·④, R6).
- **Tasks**:
  - [x] T8.1 — Write failing tests for ingredient schema and validator
    - `src/phrases/ingredients.test.ts`
    - 스키마: 키 = 항목 `atc`, ATC 5단계 형식(`/^[A-Z]\d{2}[A-Z]{2}\d{2}$/`), `names.ko`·`inn`·`innZh` 비어 있지 않음, `productNames` ≥ 1, `ediCodes`는 빈 배열 허용, 같은 제품명(정규화 후)·EDI 코드가 두 항목에 있으면 실패, 항목 객체의 정의되지 않은 키 거부(`.strict()`)
    - `validateIngredients(raw)`: 정상 → `{ ok: true, dict }`, 위반 → `{ ok: false, errors }`(모든 항목 `{ lang: "ingredients", path, message }`, `path`는 점 경로). Story 11의 `loadPhrases`가 이 오류를 그대로 쓴다
  - [x] T8.2 — Write failing lookup tests with real Medication inputs and a test dictionary
    - 테스트 사전 픽스처 `src/phrases/__fixtures__/test-ingredients.json`: 항목 2개 이상, 하나는 `ediCodes: ["641900010"]` 같은 EDI 코드와 제품명 `"테스트정 500밀리그램"`을 가진다(실데이터 `ediCodes`가 비어 있어도 분기를 검증하기 위함, R10)
    - 입력은 모두 `MedicationSchema.parse`를 통과한 실제 `Medication` 객체로 만든다
    - ① ATC: `ingredientCode` = 사전 키 → `found: true`; 사전에 없는 ATC → 다음 단계로 넘어가 `productName`으로 찾음/못 찾음 각 1케이스
    - ② EDI: `productName: "EDI 641900010"` → 그 항목 `found: true`; `"EDI 999999999"` → `found: false`(③으로 넘어가지 않음); `"EDI  641900010"`(공백 여러 개)도 일치; `"EDI"`·`"EDIX 641900010"`은 EDI 형식이 아니므로 ③ 제품명 비교로 간다
    - ③ 제품명: `"테스트정500밀리그램"`·`" 테스트정 500밀리그램 "`·NFD로 분해한 같은 문자열 → `found: true`; `"테스트정"`(부분 문자열) → `found: false`
    - 우선순위: `ingredientCode`가 항목 A의 ATC이고 `productName`이 항목 B의 제품명이면 항목 A를 돌려준다
    - 미등재 → `{ found: false, ingredientUnknown: true, displayName: productName }`(EDI 형식 입력도 `displayName`은 `productName` 그대로)
  - [x] T8.3 — Write failing tests for example meds and the unknown-product fixture
    - 실사전 `src/data/ingredients.json`으로: 예시 세트 10건의 모든 약 → `found: true`
    - `fixtures/phrases/unknown-product.json`(`Medication[]`, 사전에 없는 제품명 1개 이상) → 모두 `ingredientUnknown: true`, `displayName === productName`
  - [x] T8.4 — Implement ingredient schema, validator and the three-step pure lookup
    - `src/phrases/ingredients.ts`: `IngredientEntrySchema`, `IngredientDictionarySchema`, `validateIngredients`, `PhraseDataIssue` 타입(`{ lang, path, message }`), `normalizeProductName(s)`(모든 공백 제거 + NFC), `EDI_PRODUCT_NAME = /^EDI\s+(\S+)$/`, `lookupIngredientIn(dict, med)`(R8 순서)
    - 조회 색인(제품명→ATC, EDI→ATC)은 검증 성공 때 한 번 만든다
  - [x] T8.5 — Author src/data/ingredients.json and the unknown-product fixture
    - ATC 코드는 WHO ATC 색인으로, `innZh`는 WHO 중국어 국제일반명으로 확인한다. EDI 코드는 확인한 것만(R10)
  - [x] T8.6 — Add lookupIngredient wrapper that never throws on invalid dictionary
    - `lookupIngredient(med)`: 처음 호출 때 `ingredients.json`을 `validateIngredients`로 한 번 검증해 보관한다. 정상이면 `lookupIngredientIn(dict, med)`, 실패면 빈 사전으로 보고 `{ found: false, ingredientUnknown: true, displayName }`(R6 방어 동작)
    - 공개 함수 테스트: `vi.resetModules()` + `vi.doMock("../data/ingredients.json", …)`으로 깨진 사전을 넣고 동적 import한 `lookupIngredient`가 예외 없이 스펙 유니온 중 하나를 돌려준다
- **Completion Criteria**:
  - [x] `npx vitest run src/phrases/ingredients` 통과
  - [x] 테스트 사전 픽스처로 R8 세 분기(ATC·`"EDI <코드>"`·정규화 제품명) 각각 일치·불일치 케이스, ATC가 제품명보다 우선하는 케이스, EDI 형식 불일치가 제품명 비교로 넘어가지 않는 케이스가 있다
  - [x] 모든 조회 테스트 입력이 `MedicationSchema.parse`를 통과하는 `Medication`이다(테스트 헬퍼에서 parse)
  - [x] 별칭 중복(정규화 후 같은 제품명, 같은 EDI 코드) 거부 케이스가 있다
  - [x] `validateIngredients`가 잘못된 사전에 예외 없이 `{ ok: false, errors: { lang: "ingredients", path, message }[] }`를 돌려준다(테스트)
  - [x] 깨진 사전에서도 `lookupIngredient`가 예외를 던지지 않고 스펙 §3.3 유니온만 돌려준다(공개 함수 테스트)
  - [x] 예시 세트 10건의 모든 약이 실사전으로 `found: true` (F3 ④) — 실패 0건
  - [x] `fixtures/phrases/unknown-product.json`의 모든 약이 `ingredientUnknown: true`이고 `displayName === productName`
  - [x] `grep -n "throw" src/phrases/ingredients.ts` 결과 0줄
  - [x] `npm run typecheck`·`npm run lint`·`npm test`(커버리지 80% 이상) 통과
- **Done**: 9f1027c98852026ece8dbb59e6fcddc964d35f15
- **Commit**: `feat(data): 성분명 사전과 성분 조회 추가`

### [x] Story 9: 언어 파일 스키마와 데이터 일관성 검사기
- **Type**: tdd
- **Goal**: 언어 파일 계약(`FIXED_KEYS`·`EDUCATION_CODES`·`UNIT_CODES`·`MEAL_CODES`·`DEPARTMENT_CODES`·슬롯 4개·`EXPECTED_PLACEHOLDERS`)과 그 계약으로 정의한 Zod 스키마, 원본 파싱 객체를 언어마다 계약과 대조하는 검사 함수, 원본 JSON 중복 키 검사기, 이를 묶어 `{ valid, errors }`를 돌려주는 `checkLanguageFiles`를 인라인 픽스처로 검증한다. 판정 기준은 다른 언어가 아니라 선언된 계약이다(F3 ③의 검사 도구, 스펙 §3.6, R14·R15). Story 10(배포 전 데이터 테스트)과 Story 11(실행 시 검증)이 같은 판정을 쓴다.
- **Tasks**:
  - [x] T9.1 — Write failing tests for the raw JSON duplicate-key detector
    - `src/phrases/duplicateKeys.test.ts`: `findDuplicateKeys(text): { path: string, key: string }[]`
    - 같은 객체 안 중복 1개 → 1건(경로 포함), 다른 객체의 같은 키 → 0건, 중첩 객체·배열 안 객체, 문자열 안 `"key":` 형태·이스케이프된 따옴표(`\"`)는 키로 보지 않음, 깨진 JSON → 예외(배포 전 테스트 전용 검사기이므로 공개 데이터 함수의 무예외 계약과 무관)
  - [x] T9.2 — Implement findDuplicateKeys with a small JSON tokenizer
    - `src/phrases/duplicateKeys.ts`: 객체 스택마다 키 집합을 유지한다(`JSON.parse`로는 잡지 못하므로, 스펙 §3.6)
  - [x] T9.3 — Write failing tests for per-language contract checks on raw objects
    - `src/phrases/consistency.test.ts`(입력은 Zod를 거치지 않은 원본 객체 하나와 계약)
    - `flattenKeys(obj)`: 중첩 객체 → 점 경로 집합(R1)
    - `compareToContract(file)`: 언어 파일 하나를 R15 계약과 대조해 `{ path, kind: "missing" | "extra" }[]`를 돌려준다. 최상위·`meta`·`fixed`(점 경로 vs `FIXED_KEYS`)·`education`·`units`·`slots`·`meals`·`departments`·`templates` 각각 빠진 키 1케이스·추가 키 1케이스
    - `placeholders(text)`: `{name}` 집합 추출. `{ name }`·`{Name}`·`{{x}}` 같은 형식 오류는 별도 보고
    - `checkExpectedPlaceholders(file, EXPECTED_PLACEHOLDERS)`: 틀마다 실제 집합 = 기대 집합인지, 차이를 `{ template, missing, extra }`로 보고. `education.*`·`fixed.*` 문장에 자리 표시자가 있으면 보고
    - `findEmptyValues(file)`: `trim() === ""`인 문자열 값 경로, 빈 배열·빈 객체도 보고(`meta.sources` 제외)
    - `findUnknownCodes(codes, declared)`: 주어진 코드 중 선언된 코드 목록에 없는 것(Story 10의 예시 세트 정합성 검사용)
  - [x] T9.4 — Write failing tests for the combined checkLanguageFiles
    - `checkLanguageFiles(raw: Record<Lang5, unknown>): { valid: Partial<Record<Lang5, LanguageFile>>, errors: { lang, path, message }[] }`
      - 정상 5개 → `errors` 0, `valid` 5개
      - 한 언어(zh)가 Zod 구조 위반(예: `slots.noon`이 숫자) → `valid`에 zh 없음, 나머지 4개 있음, 오류 `{ lang: "zh", path: "slots.noon" }`
      - **ko 필수 키 누락**: ko에서 `fixed.menu.help` 삭제 → 오류는 `{ lang: "ko", path: "fixed.menu.help" }` 하나뿐, en·zh·vi·th는 모두 `valid`에 남고 그 언어 오류 0
      - **ko 추가 키**: ko에만 `templates.doseX` → 오류는 `{ lang: "ko", path: "templates.doseX" }`뿐, 다른 4개 언어 `valid`
      - ko에만 `units.EXTRA`(코드 키 객체 아래 추가 키) → `{ lang: "ko", path: "units.EXTRA" }`뿐, 다른 4개 언어 `valid`
      - en에만 최상위 `extraTop` → `{ lang: "en", path: "extraTop" }`, en만 `valid`에서 빠짐
      - th에만 `templates.doseX` → `{ lang: "th", path: "templates.doseX" }`, th만 빠짐
      - en `templates.dose`가 문자열이지만 `{days}` 대신 `{dayz}`를 담음 → `{ lang: "en", path: "templates.dose" }`
      - 5개 언어 모두 같은 잘못된 `templates.dose`(예: `{meal}` 없음) → 5개 언어 각각 `path: "templates.dose"` 오류, `valid` 0개(언어 간 비교였다면 놓쳤을 경우)
      - vi `education`에서 `NO_STOP` 누락 → `{ lang: "vi", path: "education.NO_STOP" }`, 빈 값 → 그 경로
      - 같은 `(lang, path)` 오류가 Zod와 계약 대조 양쪽에서 나와도 한 번만 보고
    - 이 함수는 원본 텍스트가 필요한 중복 키 검사를 하지 않는다(R14)
  - [x] T9.5 — Implement contract constants, strict LanguageFileSchema and checkLanguageFiles
    - `src/phrases/schema.ts`:
      - 계약 상수: `EDUCATION_CODES`(FR-02의 15개: `SWALLOW_WHOLE`, `WITH_WATER`, `MISSED_DOSE`, `NO_ALCOHOL`, `NO_DRIVING`, `NO_GRAPEFRUIT`, `GAP_DAIRY`, `NO_STOP`, `FINISH_ANTIBIOTIC`, `SEEK_CARE_NOW`, `DIZZY_SIT`, `CALL_IF_RASH`, `STORE_ROOM`, `STORE_FRIDGE`, `AWAY_CHILDREN`), `FIXED_KEYS`(Story 10 T10.2 목록), `UNIT_CODES`(`TAB`·`CAP`·`PACK`·`ML`), `MEAL_CODES`(`BEFORE_MEAL`·`WITH_MEAL`·`AFTER_MEAL`·`EMPTY_STOMACH`), `DEPARTMENT_CODES`(`IM`·`GS`·`OS`·`OG`·`PED`·`NS`·`URO`·`CS`), `SLOT_KEYS`(4개), `EXPECTED_PLACEHOLDERS`(`dose` = {dose, unit, freq, slots, meal, days}, `doseSlotMeals` = {dose, unit, freq, slotMeals, days}, `doseNoMeal` = {dose, unit, freq, slots, days}, `slotMeal` = {slot, meal}, `listSep` = {})
      - `LanguageFileSchema`: 최상위·`meta`·`slots`·`templates`는 `.strict()` 객체, `education`·`units`·`meals`·`departments`는 선언된 코드 enum 키의 정확한 레코드(빠진 키·추가 키 거부), `fixed`는 중첩 문자열 레코드(키 대조는 `FIXED_KEYS`로)
    - `src/phrases/consistency.ts`: T9.3 함수들 + `checkLanguageFiles`(언어마다 독립적으로 Zod 구조 검사 → 원본 객체 `compareToContract` → `checkExpectedPlaceholders` → `findEmptyValues`. Zod `unrecognized_keys`는 키마다 `<부모>.<키>`로 펼치고, `(lang, path)`로 합친다. 다른 언어의 결과를 참조하지 않는다. 오류가 난 언어만 `valid`에서 뺀다)
- **Completion Criteria**:
  - [x] `npx vitest run src/phrases/duplicateKeys src/phrases/consistency src/phrases/schema` 통과: 중복 키(같은 객체 1건·다른 객체 0건·문자열 안 0건), 계약 대비 빠진 키·추가 키(영역별), 자리 표시자 형식 오류, 빈 값, 없는 코드 검출 케이스 각 1개 이상
  - [x] 구조 위반 언어는 `checkLanguageFiles`의 `valid`에서 빠지고 나머지 언어는 남는다(테스트)
  - [x] ko 필수 키 누락(`fixed.menu.help`)과 ko 추가 키(`templates.doseX`, `units.EXTRA`) 사례에서 오류는 ko 항목만 보고되고 en·zh·vi·th 4개 언어는 `valid`에 남는다(테스트, `lang`·`path` 값과 다른 언어 오류 0건 단언)
  - [x] 한 언어에만 최상위 추가 키(`extraTop`)·`templates.doseX`가 있으면 그 언어·경로만 보고된다(테스트)
  - [x] 5개 언어가 같은 잘못된 자리 표시자 집합을 가진 픽스처에서 5개 언어 모두 오류가 보고된다(테스트)
  - [x] `templates.dose`에 `{days}` 대신 알 수 없는 자리 표시자가 있으면 `{ lang, path: "templates.dose" }`가 보고된다(테스트)
  - [x] `checkLanguageFiles` 구현이 다른 언어의 객체를 판정 기준으로 쓰지 않는다: `compareToContract`·`checkExpectedPlaceholders`·`findEmptyValues`의 인자는 언어 파일 하나뿐이다(타입 시그니처로 확인)
  - [x] `EDUCATION_CODES.length === 15`이고 값이 FR-02 목록과 같다(테스트), `FIXED_KEYS`에 `chapters.*` 10개·`menu.*` 6개가 있다(테스트)
  - [x] `npm run typecheck`·`npm run lint`·`npm test`(커버리지 80% 이상) 통과
- **Done**: 1262d8f8b0b9da457b9b7eed85211cc634576e62
- **Commit**: `feat(phrases): 언어 파일 스키마와 일관성 검사기 추가`

### [x] Story 10: 5개 언어 검수 문장 데이터
- **Type**: config
- **Goal**: ko·en·zh·vi·th 언어 파일 초안(데이터 산출물)을 작성하고, Story 9의 `checkLanguageFiles`(실행 시 검증과 같은 판정, R15)와 중복 키 검사로 배포 전 데이터 테스트를 더한다(FR-02·06, F3 ②·③, 스펙 §3.4·§3.5·§3.6 테스트 부분). 새 실행 소스 동작은 없고, 공개 로더 연결은 Story 11에서 한다.
- **Tasks**:
  - [x] T10.1 — Save the Story-start content snapshot
    - `node scripts/tree-snapshot.ts save docs/_local/active/medi-clear-foundation/tree.story10-start.json` (R16)
  - [x] T10.2 — Author ko, en, zh, vi and th language files
    - 경로: `src/data/i18n/{ko,en,zh,vi,th}.json`
    - `fixed` 키(output-patient §3.8을 구체화, R1, Story 9 `FIXED_KEYS`와 같음):
      - `chapters.cover`, `chapters.myMeds`, `chapters.myCondition`, `chapters.todoDont`, `chapters.callIf`, `chapters.nextVisit`, `chapters.record`, `chapters.help`, `chapters.questions`, `chapters.emergency` (10개)
      - `disclaimer`, `aiBadge`, `aiNote`, `scanQr`, `langName`
      - `record.date`, `record.temperature`, `record.pain`, `record.dose`
      - `help.1345.name`, `help.1345.hours`, `help.danuri.name`, `help.danuri.hours`, `help.119.name`, `help.119.hours`
      - `questions.q1`, `questions.q2`, `questions.q3`
      - `emergency.procedures`, `emergency.meds`, `emergency.allergies`, `emergency.wardPhone`
      - `menu.review`, `menu.question`, `menu.callIf`, `menu.nextVisitMeds`, `menu.emergency`, `menu.help` (6개)
      - `patient.errorReissue`, `patient.offline`, `patient.toKorean`, `patient.addCalendar`, `patient.calendarTitle`
    - `units`: `TAB`(정), `CAP`(캡슐), `PACK`(포), `ML`(mL). en은 한 형태(R4)
    - `slots`: `morning`·`noon`·`evening`·`bedtime`
    - `meals`: `BEFORE_MEAL`(식전), `WITH_MEAL`(식사와 함께), `AFTER_MEAL`(식후), `EMPTY_STOMACH`(공복)
    - `departments`: `IM`(내과), `GS`(외과), `OS`(정형외과), `OG`(산부인과), `PED`(소아청소년과), `NS`(신경외과), `URO`(비뇨의학과), `CS`(흉부외과)
    - `templates`: `dose`·`doseSlotMeals`·`doseNoMeal`(en은 스펙 §3.4·A-12 문구 그대로, vi `dose`는 PRD 문구 그대로, ko·zh·th는 `EXPECTED_PLACEHOLDERS`와 같은 집합), `slotMeal`, `listSep`(ko·en·vi·th `, `, zh `、`)
    - 모든 파일 `meta.reviewed: false`, `meta.lang` = 파일 이름. zh·vi 초안은 AHRQ·캘리포니아 약사회 UMS 번역 표현을 참고하고 `meta.sources`에 출처를 적는다. th는 `sources: []` 허용(Q-2)
    - `npx biome format --write src/data`로 포맷을 맞춘다
  - [x] T10.3 — Add pre-deploy data tests using the same checks as runtime validation
    - `src/data/i18n/i18n.test.ts`(JSON을 직접 import하고 원본 텍스트는 `fs.readFileSync`, 검사 로직은 Story 9 함수만 호출):
      - `checkLanguageFiles({ ko, en, zh, vi, th })`의 `errors` 0건, `valid` 5개 — 언어마다 구조·계약 대비 빠진 키·추가 키·`EXPECTED_PLACEHOLDERS`·빈 값·`education` 15개를 검사(Story 11 실행 시 검증과 같은 함수·같은 판정)
      - F3 ③ 문구 그대로의 확인(보조): 5개 파일의 `flattenKeys` 집합이 서로 같고, `templates.*` 틀마다 `placeholders` 집합이 5개 언어에서 같다
      - 원본 텍스트 중복 키 0(`findDuplicateKeys`) — 5개 언어 파일과 `src/data/ingredients.json`
      - 5개 파일 각각 `meta.lang` === 파일 이름(`ko.json` → `"ko"` 등), `meta.reviewed === false`(Q-1)
      - en `templates.dose` = `Take {dose} {unit} {freq} times a day ({slots}, {meal}) for {days} days.`, vi `templates.dose` = `Mỗi lần {dose} {unit}, ngày {freq} lần ({slots}, {meal}), trong {days} ngày.` 글자 그대로
      - zh·vi `meta.sources` 항목 ≥ 1, 각 항목 비어 있지 않음(스펙 §3.5)
      - 예시 세트 정합성(`findUnknownCodes`): `fixtures/examples/index.json`의 모든 `dept` ∈ `DEPARTMENT_CODES`, 예시 약의 모든 `unitCode` ∈ `UNIT_CODES`, 모든 `slots[].mealCode` ∈ `MEAL_CODES`
- **Completion Criteria**:
  - [x] `npx vitest run src/data` 통과
  - [x] `checkLanguageFiles` 오류 0건·`valid` 5개: 언어마다 계약 대비 빠진 키·추가 키 0, `fixed` 키 = `FIXED_KEYS`, 빈 값 0, 틀별 자리 표시자 = `EXPECTED_PLACEHOLDERS`, `education` 코드 집합 = FR-02 15개 (F3 ②·③)
  - [x] 5개 파일의 키 집합이 서로 같고 틀별 자리 표시자 집합이 5개 언어에서 같다(테스트, F3 ③)
  - [x] 5개 언어 파일과 `src/data/ingredients.json`의 원본 JSON 중복 키 0 (F3 ③)
  - [x] 5개 파일 각각 `meta.lang`이 파일 이름과 같다(테스트)
  - [x] en·vi `templates.dose`가 PRD FR-06 문구와 글자 그대로 같다(테스트)
  - [x] 5개 파일 모두 `meta.reviewed === false`
  - [x] zh·vi `meta.sources`가 비어 있지 않은 항목을 1개 이상 가진다(테스트)
  - [x] 예시 세트의 모든 진료과·단위·식사 코드가 선언된 코드 목록(= 언어 파일 키)에 있다(테스트)
  - [x] 변경 범위(커밋 전, 내용 비교): `node scripts/tree-snapshot.ts save $D/tree.story10-end.json` 후 `node scripts/tree-snapshot.ts diff $D/tree.story10-start.json $D/tree.story10-end.json --allow '^src/data/i18n/((ko|en|zh|vi|th)\.json|i18n\.test\.ts)$'` exit 0. 허용 목록은 5개 언어 파일과 그 테스트 파일뿐이다. `src/` 실행 소스·`scripts/`·설정 파일의 추가·수정·삭제·이동, 시작 때 ` M`이던 파일의 내용 변경, 시작 때 있던 상태 줄의 사라짐(되돌림)은 모두 exit 1이 된다(Story 6 검증 예 1·2)
  - [x] `npm run typecheck`·`npm run lint`(JSON 포함)·`npm test`(커버리지 80% 이상) 통과
- **Done**: b2592471c7df0a7cfbc93e9c59e089eca48876ac
- **Commit**: `feat(data): 5개 언어 검수 문장 데이터 추가`

### [x] Story 11: 데이터 로더와 문장 조회 공개 API
- **Type**: tdd
- **Goal**: 6개 데이터 부분(언어 파일 5개 + 사전)을 처음 불러올 때 한 번 검증하는 `loadPhrases()`와 `phraseText(lang, code)`를 구현하고, `lookupIngredient`를 같은 로더에 연결한다. 실행 시 검증은 Story 9의 `checkLanguageFiles`(언어별 계약 대조, R14·R15 — Story 10 배포 전 테스트와 같은 판정)와 Story 8의 `validateIngredients`를 쓰고, 두 부분의 오류를 한 목록으로 모은다. 잘못된 데이터는 `loadPhrases()` 결과로만 알리고 공개 함수는 예외를 던지지 않는다(스펙 §3.4·§3.6, R6·R7).
- **Tasks**:
  - [x] T11.1 — Write failing tests for per-part validation
    - `src/phrases/load.test.ts`: `validateParts(raw)` 순수 함수 → `{ languages: Partial<Record<Lang5, LanguageFile>>, ingredients?: Dict, errors: PhraseDataIssue[] }`
      - 정상 → 6개 부분 모두 있고 `errors` 0
      - ko 파일에서 필수 키(`fixed.menu.help`) 누락 → `languages.ko`만 없음, 나머지 4개 언어와 `ingredients` 있음, `errors`는 `lang: "ko"` 항목뿐
      - en에만 `templates.doseX` 추가 키 → `languages.en`만 없음, `errors`에 `{ lang: "en", path: "templates.doseX" }`(R15 판정 그대로)
      - en `templates.dose`가 `{days}` 대신 `{dayz}`를 담은 문자열 → `languages.en` 없음, `errors`에 `{ lang: "en", path: "templates.dose" }`
      - 사전만 위반 → `ingredients` 없음, `errors` 전부 `lang: "ingredients"`
      - en과 사전이 함께 위반 → `errors`에 `lang: "en"`과 `lang: "ingredients"` 항목이 모두 한 목록에 있다
  - [x] T11.2 — Write failing loadPhrases tests for broken language and dictionary
    - `src/phrases/index.test.ts`: 테스트마다 `vi.resetModules()` + `vi.doMock`으로 JSON 모듈(`../data/i18n/<lang>.json`, `../data/ingredients.json`)을 바꾼 뒤 `src/phrases/index.ts`를 동적 import, `afterEach`에서 `vi.doUnmock`
      - 정상 데이터: `loadPhrases()` → `{ ok: true, data }`, 두 번 불러도 같은 결과 객체(한 번만 검증); `phraseText("en", "NO_ALCOHOL")` = en 파일 값, 5개 언어 동작, 존재하지 않는 교육 코드(`"NOT_A_CODE"`) → `undefined`
      - en `templates.dose`가 `{days}` 대신 알 수 없는 자리 표시자를 담은 문자열(사전 정상): `loadPhrases()` → `{ ok: false, errors }`, 예외 없음, `errors`에 `{ lang: "en", path: "templates.dose", message }`가 있고 `lang: "ingredients"` 항목 0
      - ko 필수 키 누락(사전 정상): `loadPhrases()` → `{ ok: false }`, `errors` 전부 `lang: "ko"`, `phraseText("vi", "NO_ALCOHOL")`은 정상 문장(다른 언어 영향 없음)
      - 사전만 깨짐(언어 파일 정상): `loadPhrases()` → `{ ok: false, errors }`, 예외 없음, `errors` 전부 `lang: "ingredients"`
      - en과 사전이 함께 깨짐: `loadPhrases().errors`에 `lang: "en"`과 `lang: "ingredients"` 항목이 모두 있다(한 목록으로 집계)
      - 깨진 데이터에서 `phraseText`·`lookupIngredient`를 불러도 예외가 없고 스펙 반환형 중 하나다(방어 동작, R6)
  - [x] T11.3 — Implement validateParts, memoized loadPhrases and phraseText
    - `src/phrases/load.ts`: JSON 정적 import → `validateParts`(언어 파일은 `checkLanguageFiles`, 사전은 `validateIngredients`, 오류는 한 배열로 합침) → 결과 보관. `loadPhrases()`는 `errors`가 비면 `{ ok: true, data }`, 아니면 `{ ok: false, errors }`
    - `phraseText(lang, code)`: 해당 언어 부분이 `languages`에 없거나 코드가 없으면 `undefined`
  - [x] T11.4 — Rewire lookupIngredient to the shared loader and re-export the public API
    - `lookupIngredient`가 `validateParts`의 `ingredients` 부분을 쓴다. 없으면 빈 사전으로 본다(Story 8 동작 유지). Story 8의 자체 보관 코드는 지운다
    - `src/phrases/index.ts`: `loadPhrases`, `phraseText`, `lookupIngredient`, 결과 타입(`PhraseDataIssue` 포함) 재수출. 오류 클래스·판별 함수는 두지 않는다
    - `src/phrases/index.ts` 상단 주석(한국어)에 호출자 계약을 적는다: `loadPhrases()`를 먼저 확인하고 `ok: false`이면 조회·채우기 함수를 부르지 않는다. `ingredientUnknown`은 `loadPhrases().ok`일 때만 미등재를 뜻한다
- **Completion Criteria**:
  - [x] `npx vitest run src/phrases` 통과
  - [x] `templates.dose`에 `{days}` 대신 알 수 없는 자리 표시자가 있으면 `loadPhrases()`가 예외 없이 `{ ok: false }`이고 `errors`에 그 언어와 `path: "templates.dose"`가 있다(테스트)
  - [x] ko 필수 키 누락 시 오류는 ko 항목뿐이고 다른 언어의 `phraseText`는 정상이다(테스트, Story 9·10과 같은 판정)
  - [x] 한 언어에만 `templates` 아래 추가 키가 있으면 `loadPhrases()`가 그 언어·경로를 보고한다(테스트)
  - [x] 사전만 깨지면 `loadPhrases()`가 예외 없이 `{ ok: false }`이고 오류가 전부 `lang: "ingredients"`다(테스트)
  - [x] 언어 파일과 사전이 함께 깨지면 `loadPhrases().errors` 한 목록에 두 부분의 오류가 모두 있다(테스트)
  - [x] 정상 데이터(Story 10 실데이터)에서 `loadPhrases()`가 `{ ok: true }`이고 한 번만 검증한다(테스트)
  - [x] 존재하지 않는 교육 코드로 `phraseText`를 부르면 `undefined`다(테스트)
  - [x] 깨진 데이터에서도 `phraseText`·`lookupIngredient`가 예외를 던지지 않는다(테스트)
  - [x] 공개 API에 오류 클래스·판별 함수가 없다: `grep -rnE "class \w*Error|export function is\w*Error" src/phrases --include=*.ts | grep -v ".test."` 0줄
  - [x] Story 8의 `lookupIngredient` 동작 테스트(R8 세 분기·우선순위·예시 세트 전부 `found: true`·미등재 픽스처)가 변경 없이 통과(동작 보존)
  - [x] `npm run typecheck`·`npm run lint`·`npm test`(커버리지 80% 이상) 통과
- **Done**: ad3ff1eb87e0fd0f2f309feab69530b980dfd3ec
- **Commit**: `feat(phrases): 검수 문장 로더와 조회 함수 추가`

### [x] Story 12: 복용 문장 틀 채우기
- **Type**: tdd
- **Goal**: `fillDose(lang, med)`가 틀 고르기 규칙대로 복용 문장을 만들고, 숫자를 R17 규칙(ASCII 십진 표기)으로 쓰며, 스펙 §3.4 유니온(`ok`·`missing`·`irregular`)만 돌려주고 예외를 던지지 않으며, 5개 언어 × Story 7 예시 세트의 `irregular`가 아닌 모든 약에서 남은 `{자리}`가 0개임을 확인한다(FR-06, F3 ①, C-05, PRD 11장 단위 테스트, R6).
- **Tasks**:
  - [x] T12.1 — Write failing tests for ASCII decimal number formatting
    - `src/phrases/formatNumber.test.ts`: `formatDecimal(n)`(R17)
      - `2` → `"2"`, `0.5` → `"0.5"`, `123456789.125` → `"123456789.125"`
      - `1e-7` → `"0.0000001"`, `1.5e-7` → `"0.00000015"`, `1e-6` → `"0.000001"`
      - `1e21` → `"1000000000000000000000"`, `1.234e22` → `"12340000000000000000000"`
      - `0.1 + 0.2` → `"0.30000000000000004"`(반올림 없음)
      - 결과가 항상 `/^\d+(\.\d+)?$/`이고 `e`·`,`·공백·비ASCII 숫자가 없다(위 값 전부)
  - [x] T12.2 — Write failing unit tests for template selection and results
    - `src/phrases/fillDose.test.ts`(순수 함수 `fillDoseWith(file, med)` 대상, `file`은 `checkLanguageFiles`를 통과한 언어 파일)
    - 틀 고르기: 모든 칸 `mealCode` 없음 → `doseNoMeal`; 모든 칸 같은 `mealCode` → `dose`; 칸마다 다름(일부만 있는 경우 포함) → `doseSlotMeals`, 식사 조건 없는 칸은 칸 이름만
    - en 기대 문장 예: 2정·하루 3회·아침/점심/저녁·식후·5일 → `Take 2 <unit> 3 times a day (<morning>, <noon>, <evening>, <after meals>) for 5 days.`(단어는 en 파일 값으로 조립해 비교)
    - 숫자(R17): `dose: 1e-7` → ko·en·zh·vi·th 5개 언어 모두 결과 문장에 `0.0000001`이 있고 `1e-7`·`e-`가 없다; `dose: 1e21` → 5개 언어 모두 `1000000000000000000000`; `dose: 0.5` → `0.5`; 5개 언어 결과에 태국 숫자(`[๐-๙]`)·한자 숫자 치환·천 단위 구분자가 숫자 자리에 없다(숫자 자리 값을 따로 뽑아 `/^\d+(\.\d+)?$/` 단언)
    - `missing`: `dose`·`unitCode`·`frequency`·`days` 각각 없을 때, `slots` 빈 배열일 때 해당 이름; 여러 개 동시 누락은 모두; 없는 `unitCode` → `unitCode`, 없는 `mealCode` → `slots`(R5)
    - `irregular: true` → `{ ok: false, reason: "irregular" }`(다른 필드가 빠져 있어도 irregular가 먼저)
    - 칸 순서: `slots` 배열 순서와 무관하게 morning → noon → evening → bedtime
  - [x] T12.3 — Write failing public fillDose tests for missing vs irregular
    - `src/phrases/fillDose.public.test.ts`(공개 `fillDose`, 실제 데이터 — `loadPhrases().ok === true` 전제를 테스트 첫 줄에서 확인)
      - `days` 없는 약 → 예외 없이 `{ ok: false, reason: "missing", missing: ["days"] }`
      - `irregular: true` 약 → 예외 없이 `{ ok: false, reason: "irregular" }`
      - `irregular: true`이고 `days`도 없는 약 → `reason: "irregular"`(두 결과가 섞이지 않음)
      - 유효한 약 → `{ ok: true, text }`
    - 계약 위반 호출의 방어 동작(R6, `vi.resetModules()` + `vi.doMock`): en `templates.dose`가 알 수 없는 자리 표시자를 담아 `loadPhrases()`가 `ok: false`인 상태에서 `fillDose("en", 유효한 약)`이 예외 없이 `{ ok: false, reason: "missing", missing: [] }`, `fillDose("en", irregular 약)`은 `reason: "irregular"`, 같은 약으로 `fillDose("vi", …)`는 `ok: true`
  - [x] T12.4 — Write failing data test over five languages and all example meds
    - `src/phrases/fillDose.examples.test.ts`: ko·en·zh·vi·th × 예시 세트 10건의 `irregular: false` 약 전부 → `ok: true`, 결과에 `/\{[A-Za-z]+\}/` 0건; `irregular: true` 약 전부 → `reason: "irregular"`
  - [x] T12.5 — Implement formatDecimal, fillDoseWith and the fillDose public wrapper
    - `src/phrases/formatNumber.ts`: `formatDecimal(n)` — `String(n)`이 지수 표기가 아니면 그대로, 지수 표기면 가수의 숫자열과 지수로 소수점 위치를 옮기고 0을 채운다(문자열 연산만, 반올림 없음). `Intl.NumberFormat`·`toFixed`·`toLocaleString`을 쓰지 않는다
    - `src/phrases/fillDose.ts`: `fillDoseWith(file, med)` 순수 함수 + `fillDose(lang, med)` 래퍼. 순서: `irregular` → `reason: "irregular"`; 해당 언어가 `validateParts`의 `languages`에 없으면(= `loadPhrases()`가 그 언어 오류를 이미 보고한 상태) `{ ok: false, reason: "missing", missing: [] }`; 그 밖에는 `fillDoseWith`. 숫자 자리 3개는 모두 `formatDecimal`로 쓴다
    - `{slots}`·`{slotMeals}`는 `templates.listSep`으로 잇고, `{slotMeals}` 항목은 `templates.slotMeal`로 만든다(R3)
    - 검증을 통과한 언어 파일은 `EXPECTED_PLACEHOLDERS`를 만족하므로 채운 뒤 남는 자리 표시자가 없다. 그래서 채운 뒤 자리 표시자 재검사 분기는 두지 않는다(데이터 오류의 단일 보고 경로는 `loadPhrases`)
    - `src/phrases/index.ts`에 `fillDose` 재수출
- **Completion Criteria**:
  - [x] `npx vitest run src/phrases/formatNumber src/phrases/fillDose` 통과
  - [x] `dose: 1e-7`이 5개 언어 모두에서 `0.0000001`로, `dose: 1e21`이 `1000000000000000000000`으로 출력되고, 숫자 자리 값이 모두 `/^\d+(\.\d+)?$/`이다(테스트, R17)
  - [x] `src/phrases/formatNumber.ts`·`fillDose.ts`에 `Intl.NumberFormat`·`toFixed`·`toLocaleString` 0건(`grep -nE "Intl\.NumberFormat|toFixed|toLocaleString" src/phrases/formatNumber.ts src/phrases/fillDose.ts` 0줄)
  - [x] 5개 언어 × 예시 세트 `irregular: false` 약 전부에서 남은 `{자리}` 0개 (F3 ①)
  - [x] 예시 세트 `irregular: true` 약 전부 → `{ ok: false, reason: "irregular" }` (F3 ①)
  - [x] 공개 `fillDose`가 필드 누락(`reason: "missing"`, 빠진 이름 목록)과 `irregular`(`reason: "irregular"`)를 서로 다르게 돌려준다(공개 함수 테스트)
  - [x] `loadPhrases()` 실패 뒤 계약 위반 호출에서도 `fillDose`가 예외를 던지지 않고 스펙 §3.4 유니온만 돌려준다(테스트), `grep -n "throw" src/phrases/fillDose.ts` 0줄
  - [x] 틀 고르기 3경우(`doseNoMeal`·`dose`·`doseSlotMeals` + 일부만 있는 경우) 테스트 각 1개 이상
  - [x] `missing` 5개 이름 각각과 동시 누락 테스트 통과
  - [x] 최종 게이트: `npm run build`·`npm run check:dist`·`npm run typecheck`·`npm run lint`·`npm test`(커버리지 lines·functions·branches·statements 80% 이상) 모두 exit 0, `npm run tokens:css` 후 `git diff --exit-code src/styles/tokens.css` exit 0 (F1)
- **Done**: 2b534cd20dabf0139fbb58f55c58dceb36f6bb91
- **Commit**: `feat(phrases): 복용 문장 틀 채우기 추가`

## Implementation Order Notes

- Story 1 → 2는 필수 선행(테스트 러너·스키마).
- 토큰·글꼴·도구 흐름(데이터 Story와 독립): Story 3(tdd, `tokens.ts`·`cssText.ts`) → Story 4(infra, `tokens:css` 스크립트가 Story 3 함수로 `tokens.css` 생성·주입, 진입점 import 파서) → Story 5(tdd, 글꼴 import·예문, Story 4 파서로 진입점 검사) → Story 6(infra, `check:dist`가 Story 4의 `tokens.css`와 Story 5의 글꼴 산출물을 검사하고, `tree-snapshot`이 Story 7·10의 변경 범위 검사를 제공). 각 커밋이 제공하는 명령(`tokens:css`는 Story 4부터, `check:dist`·`tree-snapshot`은 Story 6부터)은 그 시점에 존재하는 산출물로 정상 실행되도록 순서를 정했다.
- Story 7(예시 세트, config)은 Story 2의 `MedicationSchema`로 `meds.json`을 검증하고, Story 6의 `tree-snapshot`으로 변경 범위를 확인한다. 진료과·단위·식사 코드는 Story 9 상수 / Story 10 T10.2 목록을 미리 따르고, Story 10 T10.3이 정합성을 검사한다.
- Story 8(사전)은 Story 7의 예시 세트를 쓴다: 사전 v1 범위가 예시 세트 성분(A-07)이고, 테스트가 예시 약 전부의 `found: true`를 확인한다. 조회 테스트 입력은 Story 2의 `MedicationSchema`로 만든다.
- Story 9(검사기, tdd) → 10(실데이터, config) → 11(로더 연결, tdd) → 12(`fillDose`, tdd).
  - Story 10은 Story 9의 계약 상수·`checkLanguageFiles`·`findDuplicateKeys`·`findUnknownCodes`, Story 8의 실사전(`src/data/ingredients.json`, 중복 키 검사 대상), Story 6의 `tree-snapshot`을 쓴다. Story 10의 데이터 테스트가 쓰는 실행 함수는 모두 Story 9에 있다.
  - Story 11은 Story 9의 `checkLanguageFiles`와 Story 8의 `validateIngredients`·사전으로 실행 시 검증을 하고(Story 10과 같은 판정), Story 10의 실데이터로 `ok: true`를 확인한다.
  - Story 12는 Story 7의 예시 세트(5개 언어 × 예시 약 채우기), Story 10의 언어 파일, Story 11의 로더를 쓴다.
- 데이터(번역 내용)와 로더 코드를 다른 커밋으로 나눠 따로 검토·되돌릴 수 있게 했다.
- `api/`의 빌드 참조 추가는 첫 API 엔트리를 만드는 후속 토픽(#4)의 일이다(R13).

## Risks and Mitigations

| 위험 | 영향 | 완화 |
|------|------|------|
| ATC 코드·WHO 중국어 INN 오기 | 성분명이 틀린 채 환자에게 표시 | WHO ATC 색인·WHO INN 목록으로 확인, `meta.reviewed: false` 유지, 약사 검수(Q-1) |
| th 번역 참고 자료 없음 | 부정확한 태국어 초안 | 초안으로 두고 원어민 검수 1순위(Q-2) |
| jsdom이 글꼴 글리프를 그리지 않음 | 컴포넌트 테스트가 렌더링 품질을 보장하지 못함 | 자동 테스트는 예문·`lang`·진입점 import·빌드 산출물만 보고, vi 성조는 육안 1회(T5.5) |
| 호출자가 `loadPhrases()` 확인 없이 조회·채우기 함수를 부름 | 데이터 오류가 "미등재"·"빈 missing"으로 보임 | 호출자 계약을 `src/phrases/index.ts` 주석과 이 플랜 R6에 적고, check-engine·staff-ui 토픽이 `loadPhrases` 실패를 DATA·출력 잠금으로 옮긴다 |
| 코드 목록(`UNIT_CODES` 등)을 계약 상수로 고정해 후속 토픽이 코드를 더할 때 상수·5개 언어 파일을 함께 고쳐야 함 | 한쪽만 고치면 `loadPhrases` 실패 | 의도된 동작이다(빠진 번역을 배포 전에 잡는다). Story 10 테스트가 누락을 바로 보여 준다 |
| Zod `.strict()`·레코드의 오류가 키 목록 하나로 묶여 나옴 | 오류 `path`가 키 단위가 아님 | T9.5에서 키마다 `<부모>.<키>` 경로로 펼치고, 계약 대조 결과와 `(lang, path)`로 합친다 |
| 실행 시 내용 검사가 첫 로드 시간을 늘림 | 첫 화면 지연 | 데이터가 작고(언어 5개 × 수백 키) 한 번만 검증하며 결과를 보관한다 |
| EDI 코드 형식이 원본 스펙 파서 출력과 어긋남 | EDI 조회 실패 | R8 정규식(`^EDI\s+(\S+)$`)을 이 플랜에 고정하고, prescription 토픽 계획에서 같은 형식을 쓰는지 확인한다 |
| Story 시작 때 이미 미커밋 파일이 있음(현재 `docs/design/DESIGN.md`·`docs/research/`·`.gitignore` 수정 등) | 변경 범위 검사가 기존 상태를 오검출하거나, 기존 파일의 내용 변경을 놓침 | R16대로 시작·끝의 경로별 내용 해시를 비교해, 기존 상태는 그대로면 통과하고 내용이 바뀌거나 되돌려지면 검출한다 |
| `.gitignore` 시작 파일이 개행으로 끝나지 않음 | 추가 블록이 마지막 줄에 붙음 | T1.1에서 끝 문자를 확인해 기록하고, T1.7·완료 기준의 기대 블록 앞에 개행을 더한다 |
| 로컬 Node가 22.18 미만이라 `node scripts/*.ts`가 실패 | `tokens:css`·`check:dist`·`tree-snapshot` 실행 불가 | `engines`·`.nvmrc`로 버전을 고정하고, 실패하면 `node --experimental-strip-types`로 실행 |
| Vite가 작은 글꼴 파일을 base64로 인라인 | `check:dist`가 글꼴 파일을 찾지 못함 | T5.4에서 `.woff2` 인라인을 끈다 |
| `@fontsource` 파일 이름 형식이 버전마다 다름 | 굵기·패키지 분류 실패 | Story 5 빌드의 실제 파일 이름으로 `classifyFontFiles` 단위 테스트 픽스처를 만든다 |
| `vi.doMock`으로 JSON 모듈을 바꾼 테스트끼리 상태 공유 | 로더 메모이즈 결과가 다른 테스트로 샘 | 테스트마다 `vi.resetModules()` 후 동적 import, `afterEach`에서 `vi.doUnmock` |
| 첫 API 토픽이 `references` 추가를 잊음 | `api/` 코드가 타입 검사되지 않음 | R13과 Implementation Order Notes에 적어 두고, 해당 토픽 계획에서 확인한다 |
