# medi-clear-foundation Spec

**Status**: Draft
**Date**: 2026-12-09
**Author**: @smalljiny

> **Scope**: MediClear의 1단계 기반 작업이다. 프로젝트 뼈대(검증 게이트 포함), 도메인 타입(Zod), PRD FR-02·06 검수 문장 정적 데이터와 채우기 함수, 디자인 토큰, 가명 예시 세트 10건을 다룬다. 원본 스펙 `docs/_local/backlog-split/medi-clear/spec.md`(이하 "원본 스펙") §3.1·§3.2·§3.7을 구체화한다. GitHub 이슈 #1.

## 1. Overview

### 1.1 Background
MediClear MVP 스펙은 확정 뒤 6개 하위 토픽으로 나뉘었다(이슈 #1~#6). 저장소에는 아직 코드가 없다. 나머지 다섯 토픽(검사 엔진, 처방 입력, 정리·번역, 의료진 화면, 책자·QR·환자 화면)은 모두 같은 도메인 타입과 검수 문장 데이터를 쓴다. 검사 엔진은 문장 코드의 한국어 문장과 성분명 사전으로 판정하고, 처방 파서는 단위·시간 칸 코드와 성분명 사전으로 약 표를 만든다.

### 1.2 Purpose
이후 토픽이 기능 구현에서 바로 시작할 수 있게 다음을 마련한다.
- 프로젝트 뼈대와 검증 게이트(build·type-check·lint·test)
- 모든 모듈이 공유하는 도메인 타입의 단일 기준(Zod 스키마)
- PRD FR-02(자주 쓰는 교육 15개)·FR-06(성분명 사전, 복용 문장 틀, 단위·시간·식사 사전) 정적 데이터와 채우기 함수
- 디자인 토큰과 글꼴
- 이후 토픽의 검증 기준이 되는 가명 예시 세트 10건

### 1.3 Coupling Rationale
뼈대·타입·데이터·토큰은 한 PR로 묶는다. 데이터 검증 테스트는 뼈대(Vitest)와 스키마(Zod)가 있어야 돌아간다. 타입과 데이터는 따로 병합하면 쓰는 곳이 없어 동작을 확인할 수 없다. 나누면 검증 게이트 없이 병합되는 PR이 생긴다.

## 2. Goals

| ID | 목표 | 검증 기준 |
|----|------|-----------|
| F1 | 프로젝트 뼈대 | Vite + React 19 + TypeScript(strict), Vitest + Testing Library, Biome, `api/` 폴더, §3.1 폴더 구조. 빈 앱에서 `npm run build`·`npm run typecheck`·`npm run lint`·`npm test`가 모두 0 오류로 끝난다. Vitest 커버리지 기준(lines·functions·branches·statements 80%)을 설정하고 이 토픽 코드가 통과한다 |
| F2 | 도메인 타입 | `Sentence`·`Medication`·`BookletInput`·`CheckResult`·`BookletCheck`(§3.2)를 Zod 스키마로 정의하고 TypeScript 타입은 `z.infer`로만 만든다. 스키마마다 유효 예시 1개 이상 통과, 무효 예시(필수 필드 누락, 허용 밖 enum, 범위 밖 숫자) 각 1개 이상 거부를 단위 테스트로 확인한다 |
| F3 | 검수 문장 데이터 (FR-02·06) | ① 5개 언어(ko·en·zh·vi·th) × 예시 세트의 `irregular`가 아닌 모든 약에 복용 틀을 채웠을 때 남은 `{자리}` 0개(PRD 11장 단위 테스트). `irregular` 약은 `fillDose`가 `{ ok: false, reason: "irregular" }`를 돌려주는지 확인한다. 사전에 없는 성분은 별도 픽스처(`fixtures/phrases/unknown-product.json`)로 `ingredientUnknown: true`를 확인한다 ② 교육 문장 코드 집합 = FR-02의 15개 코드 ③ 5개 언어 파일의 키 집합 일치, 템플릿별 자리 표시자 집합 일치, 빈 값 0, 원본 JSON 중복 키 0 ④ 예시 세트 10건 처방의 성분 전부가 성분명 사전에 있다(A-07). 예시 세트에는 미등재 제품을 넣지 않는다(§3.8) |
| F4 | 디자인 토큰 | 원본 스펙 §3.7의 색·글꼴·간격·모서리 토큰을 `src/styles/tokens.ts` 하나에 두고 CSS 변수로 앱 루트에 주입한다. 자동 테스트: 글자색/배경 쌍 4.5:1 이상, 입력칸 테두리·포커스 링 3:1 이상. 글꼴(IBM Plex Sans·KR·Thai·Mono, Noto Sans SC)은 굵기 400·600만 자체 호스팅하고 빈 앱에 ko·zh·vi·th 예문을 렌더링하는 컴포넌트 테스트가 통과한다 |

## 3. Architecture

### 3.1 폴더 구조

| 경로 | 내용 |
|------|------|
| `api/` | Vercel 서버리스 함수 자리. 이 토픽은 `api/tsconfig.json`만 두고 엔드포인트는 #4에서 만든다 |
| `src/domain/` | Zod 스키마와 `z.infer` 타입: `Sentence`, `Medication`, `BookletInput`, `CheckResult`, `BookletCheck`. 필드는 §3.2 |
| `src/data/ingredients.json` | 성분명 사전(§3.3) |
| `src/data/i18n/{ko,en,zh,vi,th}.json` | 언어별: 책자 고정 문구, 교육 문장 15개, 단위·시간 칸·식사 조건 이름, 복용 틀, `meta` |
| `src/phrases/` | 데이터 로드·Zod 검증, 코드 → 언어별 문장, 복용 틀 채우기(§3.4) |
| `src/styles/tokens.ts` | 디자인 토큰의 단일 기준. `tokens.css`는 여기서 만든 CSS 변수만 담는다 |
| `src/styles/tokens.css` | `npm run tokens:css`(`scripts/gen-tokens-css.ts`)가 `tokens.ts`에서 생성해 커밋하는 파일. 손으로 고치지 않으며, 커밋본이 생성 결과와 다르면 테스트가 실패한다. `src/main.tsx`가 불러와 `:root`에 주입한다 |
| `src/test/` | 테스트 설정(`setup.ts`)과 진입점 import 파서(`entryImports.ts`) |
| `scripts/` | Node 스크립트: `gen-tokens-css.ts`(tokens.css 생성), `check-dist.ts`(빌드 산출물의 토큰 변수·글꼴 파일 검사), `tree-snapshot.ts`(경로별 내용 스냅숏으로 변경 범위 검사). Node 내장 타입 제거로 실행하므로 Node `^22.22.2 || ^24.15.0 || >=26.0.0`(`engines`, 잠금 파일의 `jsdom` 요구 범위와 같음)이 필요하다. `.nvmrc`는 게이트를 검증한 `24.22.3`으로 고정한다 |
| `src/app/` | 빈 앱 껍데기(토큰·글꼴 적용 확인용 루트 컴포넌트) |
| `fixtures/phrases/unknown-product.json` | 사전에 없는 제품명 픽스처(F3 ①, §3.6) |
| `fixtures/examples/ex01`~`ex10/` | 가명 예시 세트: `memo.txt`(퇴원 교육 메모), `meds.json`(`Medication[]`, `source: "text"`). KR Core JSON·처방전 PDF 형식은 #3에서 같은 처방으로 만든다 |

- 테스트 파일은 대상 옆에 `*.test.ts(x)`로 둔다.
- `package.json` 스크립트: `dev`, `build`(tsc -b + vite build), `typecheck`, `lint`(biome check), `test`(vitest run --coverage), `tokens:css`(tokens.css 생성), `check:dist`(빌드 산출물 검사, `build` 뒤 실행).

### 3.2 도메인 계약
원본 스펙 §3.2를 영문 필드명으로 고정한다. 이 절이 #2~#6이 공유하는 계약이다.

- `Sentence { id: string, section: "myMeds"|"myCondition"|"todo"|"dont"|"callIf"|"nextVisit", ko: string, evidence, kind: "phrase"|"dose"|"free", code?: string, translated?: string, backTranslated?: string, aiTranslated: boolean, status: Status, reasons: Reason[], translateState: "notNeeded"|"ok"|"forwardFailed"|"backFailed", confirmed: boolean }`
  - `evidence`: `{ type: "memo", lines: number[] }` | `{ type: "checked", code: string }` | `{ type: "prescription", medIndex: number }`
- `Medication { productName: string, ingredientCode?: string, dose?: number, unitCode?: string, frequency?: number, slots: { slot: "morning"|"noon"|"evening"|"bedtime", mealCode?: string }[], days?: number, freeText?: string, irregular: boolean, slotsDefaulted?: boolean, confirmed: boolean, manualFields: string[], source: "krcore"|"pdf"|"text", sourceText?: string }`
- `BookletInput { lang: "en"|"zh"|"vi"|"th", memo: string, wardPhone: string, dischargeDate: string (YYYY-MM-DD), patientName?: string, nextVisit?: { date: string, time?: string, deptCode?: string }, allergies?: string, procedures?: string, checkedCodes: string[], meds: Medication[] }`
- `Status = "pass"|"phrase"|"yellow"|"red"`
- `Reason { rule: RuleId, message: string, field?: string }`. `RuleId = "R1"|"R2m"|"R2t"|"R2b"|"R3m"|"R3b"|"R4"|"Y1"|"Y2"|"Y3"|"Y4"|"Y5"|"Y6"|"Y7"|"DATA"|"EXC"`. R1~R4·Y1~Y6은 원본 스펙 §3.3의 규칙이다. Y7은 원본 스펙이 ID 없이 둔 구절 노랑(지시 대응 불명확, 지시 누락·추가 의심)에 이 스펙이 붙인 ID다. DATA는 문장 틀·데이터 누락(FR-19)이다. EXC는 검사할 수 없는 경우(검사 중 예외, 정규화할 수 없는 숫자)다. `slotsDefaulted`는 처방 파서(#3)가 복용 시점 없이 횟수별 기본 칸을 채웠을 때 `true`이고 검사 엔진의 Y3 판정에 쓴다. `Medication.confirmed`는 약 표 행의 확인 상태, `BookletCheck.missingTemplates`는 문장·행에 속하지 않는 없는 틀 ID 목록이다(check-engine 스펙 §3.8에서 보완).
- `CheckResult { target: { kind: "sentence", id: string } | { kind: "med", index: number }, status: Status, reasons: Reason[] }` — 검사 엔진(#2)이 문장·약 표 행마다 하나씩 만든다. `status`는 `reasons`에서 가장 높은 등급(red > yellow > phrase > pass)이다.
- `BookletCheck { results: CheckResult[], outputLocked: boolean, lockReasons: ("unconfirmed"|"red"|"noWardPhone"|"missingTemplate")[], missingTemplates: string[] }` — 출력 잠금(FR-10·19) 계산 결과.
- **숫자 제약의 경계**: Zod는 형식만 막는다 — `dose`는 0보다 큰 수, `frequency`·`days`는 1 이상 정수. 임상 범위(횟수 1~4, 일수 1~90)는 Zod가 아니라 검사 엔진의 Y2가 판정한다. 그래야 범위 밖 값을 노랑으로 보여 줄 수 있다.

### 3.3 성분명 사전 (FR-06)
- 항목: `{ atc, aliases: { productNames[], ediCodes[] }, names: { ko, inn, innZh } }`. 키는 ATC 5단계 코드다. 원본 스펙 §3.4에서 KR Core 성분 확장(`krcore-medicationIngredient`)이 ATC를 쓰기 때문이다.
- 표시 언어 규칙은 PRD FR-06 그대로다: zh = WHO 공식 중국어 국제일반명(`innZh`), en·vi·th = 영문 국제일반명(`inn`), ko = 한국어 성분명(`ko`, 의료진 화면·응급 카드용).
- `lookupIngredient(med): { found: true, entry } | { found: false, ingredientUnknown: true, displayName: productName }`. 찾는 순서: ① `ingredientCode`가 사전의 ATC 키와 같음 → ② `productName`이 `^EDI\s+(\S+)$` 형식이면 잡은 코드를 `aliases.ediCodes`와 문자 그대로 비교하고, 없으면 ③으로 넘어가지 않고 미등재 → ③ `productName`을 정규화(모든 공백 제거 + NFC)해 같은 정규화를 거친 `aliases.productNames`와 완전 일치. 부분 일치는 하지 않는다. 앞 단계에서 찾으면 뒤 단계는 보지 않는다. 찾지 못한 결과를 노랑(Y4)으로 판정하는 것은 검사 엔진(#2)이다.
- 정규화 후 같은 제품명이나 같은 EDI 코드가 두 항목에 있으면 사전 검증이 실패한다. EDI 코드는 확인한 것만 넣고, 확인하지 못하면 빈 배열로 둔다(v1 실데이터는 17개 항목 모두 빈 배열이며, EDI 분기는 테스트 사전 픽스처로 검증한다).
- `ingredientUnknown: true`는 `loadPhrases().ok === true`일 때만 "사전에 없는 성분"을 뜻한다. 사전 자체가 깨졌으면 `lookupIngredient`는 빈 사전으로 보고 예외 없이 `found: false`를 돌려준다.
- v1 범위: 예시 세트 10건 처방의 성분 전부(A-07).

### 3.4 언어 파일과 복용 틀 (FR-06)
- 언어 파일 키: `meta`(`lang`, `reviewed: boolean`, `sources: string[]`), `fixed`(책자 고정 문구: 항목 제목·고지문·이럴 땐?·응급 카드 제목 등. 키 목록은 output-patient 스펙 §3.8에서 정한다), `education`(FR-02 15개 코드 → 문장), `units`, `slots`(morning·noon·evening·bedtime), `meals`(식전·식사와 함께·식후·공복 등 코드), `departments`(다음 진료 과 코드 → 과 이름, staff-ui 스펙 §3.6에서 보완), `templates`.
- 코드 목록(5개 언어 파일과 `src/phrases/schema.ts` 계약 상수가 같다):
  - `units`: `TAB`·`CAP`·`PACK`·`ML`. en 단위 이름은 단수·복수 구분 없이 한 형태(`tablet(s)` 형)다
  - `meals`: `BEFORE_MEAL`·`WITH_MEAL`·`AFTER_MEAL`·`EMPTY_STOMACH`
  - `departments`: `IM`·`GS`·`OS`·`OG`·`PED`·`NS`·`URO`·`CS`
  - `fixed`: 43개 키(중첩 객체를 점 경로로 펼쳐 비교). `chapters.*` 10개(`cover`·`myMeds`·`myCondition`·`todoDont`·`callIf`·`nextVisit`·`record`·`help`·`questions`·`emergency`), `disclaimer`·`aiBadge`·`aiNote`·`scanQr`·`langName`, `record.*` 4개, `help.{1345,danuri,119}.{name,hours}` 6개, `questions.q1~q3`, `emergency.*` 4개, `menu.*` 6개, `patient.*` 5개
  - 코드를 더할 때는 계약 상수와 5개 언어 파일을 함께 고친다. 한쪽만 고치면 `loadPhrases`가 실패한다
- 자리 표시자는 `{name}` 형식만 쓴다(`name`은 `[a-z][A-Za-z0-9]*`).
- 목록 연결 틀: `templates.listSep`(목록 구분자, ko·en·vi·th `, `, zh `、`)과 `templates.slotMeal`(`{slot}`·`{meal}`, 칸마다 식사 조건이 다를 때 한 칸)을 둔다. `{slots}`·`{slotMeals}`는 이 둘로 잇는다. 둘 다 5개 언어 공통 키다.
- `templates.dose`: PRD FR-06의 en·vi 틀을 글자 그대로 쓴다.
  - en `Take {dose} {unit} {freq} times a day ({slots}, {meal}) for {days} days.`
  - vi `Mỗi lần {dose} {unit}, ngày {freq} lần ({slots}, {meal}), trong {days} ngày.`
  - ko·zh·th는 같은 자리 표시자 집합으로 만든다.
- `templates.doseSlotMeals`: 칸마다 식사 조건이 다른 약(변경표 C-10, 예: 아침 식전 + 저녁 식후)에 쓴다. 자리 표시자는 `{dose} {unit} {freq} {slotMeals} {days}`. 예: en `Take {dose} {unit} {freq} times a day ({slotMeals}) for {days} days.` 칸마다 식사 조건이 같으면 `dose` 틀을 쓴다. 같은지는 번역 문자열이 아니라 `mealCode`로 판정한다.
- `templates.doseNoMeal`: 모든 칸에 `mealCode`가 없는 약(예: KR Core `when`이 `MORN`·`HS`뿐)에 쓴다. 자리 표시자는 `{dose} {unit} {freq} {slots} {days}`. 예: en `Take {dose} {unit} {freq} times a day ({slots}) for {days} days.`
- 틀 고르기: 모든 칸에 `mealCode`가 없음 → `doseNoMeal`, 모든 칸의 `mealCode`가 같음 → `dose`, 칸마다 다름(일부만 있는 경우 포함) → `doseSlotMeals`(식사 조건이 없는 칸은 칸 이름만 적는다).
- `fillDose(lang, med)`는 `{ ok: true, text }`, `{ ok: false, reason: "missing", missing: string[] }`(빠진 필드 이름: `dose`·`unitCode`·`frequency`·`slots`·`days`), `{ ok: false, reason: "irregular" }`(`irregular` 약, Y6 — 자유 용법 문장은 이 함수가 만들지 않는다) 중 하나를 돌려준다. 예외는 던지지 않는다.
  - 판정 순서: `irregular` → 그 언어 데이터가 검증에서 빠졌으면 `{ ok: false, reason: "missing", missing: [] }` → 채우기.
  - 사전에 없는 `unitCode`는 `missing`에 `unitCode`, 사전에 없는 `mealCode`는 `missing`에 `slots`로 보고한다. 여러 필드가 빠지면 모두 보고한다.
  - 칸은 `slots` 배열 순서와 상관없이 morning → noon → evening → bedtime 순서로 쓴다.
- 숫자는 모든 언어에서 아라비아 숫자로 쓴다(변경표 C-05). `dose`·`freq`·`days` 자리는 ASCII 십진 표기다: 지수 표기·반올림·자릿수 제한·천 단위 구분자·언어별 숫자 치환이 없다. `String(n)`을 기준으로 하고, 지수 표기면 소수점만 옮겨 0을 채운다(예: `1e-7` → `0.0000001`, `1e21` → `1000000000000000000000`, `0.1 + 0.2` → `0.30000000000000004`).
- 코드 → 문장 함수 `phraseText(lang, code)`는 없는 코드면 `undefined`를 돌려준다. 그 경우 출력을 차단하는 것은 의료진 화면(#5, FR-19)이다.

### 3.5 번역 초안 (PRD Q-1)
- 모든 언어 파일은 `meta.reviewed: false`로 시작한다. PRD Q-1대로 초안으로 개발하고 데모 전에 원어민·약사가 검수한다.
- zh·vi 초안은 AHRQ·캘리포니아 약사회가 공개한 검증된 표준 복약 지시문(UMS) 번역의 표현을 참고하고, 참고한 출처를 `meta.sources`에 적는다. th는 검증된 참고 번역이 없다(§6 Q-2).
- ko는 원본 메모 언어이므로 의료진이 읽는 기준 문장이다.

### 3.6 데이터 검증
- 테스트(빌드 전): 5개 언어의 키 집합 일치, 템플릿별 자리 표시자 집합 일치, 빈 문자열 0, 원본 JSON 텍스트의 같은 객체 안 중복 키 0(`JSON.parse`는 뒤 값으로 덮어써 잡지 못하므로 텍스트를 따로 검사), `education` 코드 집합 = FR-02의 15개, 예시 세트 성분 전부 사전에 있음(미등재 확인은 `fixtures/phrases/unknown-product.json`으로 따로).
- 실행 시: `src/phrases`가 데이터(언어 파일 5개 + 성분명 사전)를 처음 불러올 때 한 번 검증하고 결과를 보관한다. `loadPhrases(): { ok: true, data } | { ok: false, errors: { lang, path, message }[] }`. 실패하면 예외 대신 이 오류 결과를 돌려주고, 이를 출력 차단(FR-19)으로 잇는 것은 #5다.
  - 검증 내용: Zod 구조 검사에 더해, `meta.lang`이 그 언어와 같은지 보고, 언어마다 선언된 계약(§3.4 코드 목록·`fixed` 키·슬롯 4개·틀별 자리 표시자 집합)과 대조해 빠진 키·추가 키·자리 표시자 차이·빈 값을 본다. `education`·`fixed` 문장과 `units`·`slots`·`meals`·`departments` 값에 자리 표시자가 있으면 오류다. 배포 전 테스트와 같은 판정 함수(`checkLanguageFiles`, `validateIngredients`)를 쓴다. 원본 JSON 중복 키는 실행 시에 원본 텍스트가 없으므로 배포 전 테스트에서만 검사한다.
  - 판정 기준은 다른 언어가 아니라 선언된 계약이다. 한 언어가 깨져도 다른 언어는 정상으로 남는다(`phraseText`·`fillDose`는 깨진 언어만 방어 동작).
  - 오류 항목의 `lang`은 `"ko"|"en"|"zh"|"vi"|"th"|"ingredients"`이고, `path`는 점 경로(예: `templates.dose`)다. 언어 파일 오류는 같은 `(lang, path)`를 하나로 합친다(사전 오류는 합치지 않는다). 모든 부분의 오류를 한 목록으로 모은다.
  - 호출자 계약: `loadPhrases()`를 먼저 확인하고, `ok: false`이면 `lookupIngredient`·`fillDose`·`phraseText`를 부르지 않는다.

### 3.7 디자인 토큰
- 원본 스펙 §3.7의 값을 그대로 옮긴다: 색(canvas·surface-1·ink·ink-muted·hairline·control-border·primary·상태 4종), 글꼴 순서, 글자 크기·굵기(400 이상), 간격, 모서리, 포커스 링 2px.
- 대비 테스트는 `tokens.ts`의 쌍 목록(글자/배경, 테두리/배경)을 읽어 WCAG 상대 휘도로 계산한다.
- 글꼴: `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-sans-kr`, `@fontsource/ibm-plex-sans-thai`, `@fontsource/ibm-plex-mono`, `@fontsource/noto-sans-sc`, 굵기 400·600만 불러온다.

### 3.8 가명 예시 세트
- 10건. 진료과·처방 유형을 섞는다: 일반 복용(하루 1~4회), 칸마다 식사 조건이 다른 약 1건 이상, 필요시 약(Y6) 1건 이상, 모든 칸에 식사 조건이 없는 약 1건 이상, 금지 표현·기간 숫자가 든 메모. 모든 약의 성분은 사전에 등재한다(사전에 없는 제품명 사례는 §3.6의 별도 픽스처).
- 실제 환자 정보를 쓰지 않는다. 이름·등록번호는 넣지 않는다.
- 오류를 넣은 판은 #2(검사 엔진)에서 이 세트를 바탕으로 만든다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| 뼈대 포함 | Vite·Vitest·Biome·폴더 구조를 이 토픽에 포함한다 | 첫 PR이라 검증 게이트를 여기서 세워야 한다(사용자 결정) |
| 타입의 단일 기준 | Zod 스키마 → `z.infer`. 손으로 쓴 중복 타입을 두지 않는다 | 런타임 검증과 타입이 어긋나지 않게 한다 |
| i18n 라이브러리 | 쓰지 않는다. 언어별 JSON + 자체 채우기·조회 함수 | 고정 문장 수가 적고 복수형·서식 규칙이 필요 없다. PRD 9장의 "새 라이브러리는 필요할 때만" 원칙 |
| 데이터 검증 시점 | 테스트에서 검사하고, 처음 불러올 때 Zod로 한 번 더 검사 | 데이터 오류를 배포 전에 잡고, 남은 오류는 FR-19 출력 차단으로 잇는다 |
| 성분명 사전 키 | ATC 5단계 코드 + 제품명·EDI 별칭 | KR Core 성분 확장이 ATC를 쓴다(원본 스펙 §3.4) |
| 성분명 표시 언어 | PRD FR-06 그대로(zh = WHO 중국어 국제일반명, 나머지 = 영문 국제일반명) | PRD 준수 |
| 복용 틀 en·vi | PRD FR-06 문구 그대로 | PRD 준수 |
| 복용 틀 추가 (PRD 추가) | `doseSlotMeals`·`doseNoMeal` 틀을 더한다 (변경표 A-12) | PRD 틀은 식사 조건 자리가 하나뿐이라 칸마다 다른 식사 조건(C-10)도, 식사 조건이 없는 처방도 그대로 채울 수 없다 |
| 규칙 ID Y7 | 원본 스펙이 ID 없이 둔 구절 노랑에 Y7을 붙인다 | `CheckResult.reasons`가 규칙 ID로 이유를 구분하려면 모든 판정에 ID가 필요하다 |
| Zod 숫자 제약 | 형식(양수·정수)만 막고 임상 범위는 검사 엔진 Y2가 판정 | 범위 밖 값을 거부하면 노랑으로 보여 줄 수 없다 |
| 개발 순서 (PRD 변경) | 이 토픽이 1단계다 (변경표 D-04) | 검사 엔진과 처방 입력이 이 데이터를 쓴다 |
| 예시 세트 위치 | 가명 메모 + 약 표 10건을 이 토픽에서 만든다 | 사전 범위(A-07)와 이후 토픽의 검증 기준이 이 세트를 쓴다 |
| 글꼴 | `@fontsource` 5개 패키지, 굵기 400·600 | 자체 호스팅(변경표 A-11), 내려받는 크기를 줄인다 |

## 5. Non-goals

- 검사 규칙 판정(#2), 처방 파싱과 KR Core·PDF 예시 파일(#3), API·처리 흐름(#4), 화면(#5·#6), QR(#6)
- 오류를 넣은 예시 판(#2)
- 원어민·약사 검수 작업 자체(PRD Q-1, 데모 전 수동)
- 성분명 사전 v1 이후 확장
- 서비스 워커·PWA 설정(#6)

## 6. Open Questions

| ID | 질문 | 지금 처리 |
|----|------|-----------|
| Q-1 | 검수 문장(성분명 사전·복용 틀·교육 문장)을 누가 검수하나 (PRD Q-1) | 초안으로 개발, `meta.reviewed: false` 유지 |
| Q-2 | 태국어 복용 틀·교육 문장의 검증된 참고 번역이 없다 | 초안 작성, 원어민 검수 1순위 |
| Q-3 | 교육 문장에 «상처 관리»·«낙상 주의»를 더할지 (변경표 D-03) | FR-02 15개 유지 |
| Q-4 | IBM Plex Sans가 베트남어 성조 조합을 모두 바르게 그리는지 | F4 컴포넌트 테스트 통과. 확인 1회는 헤드리스 Chrome 159의 2배 캡처로 하여 `ữ ặ ỗ ẫ` 정상으로 기록했다. 사람 육안 확인은 원어민 검수 때 다시 한다 |

## 7. Related Documents

- 원본 스펙: `docs/_local/backlog-split/medi-clear/spec.md`
- PRD: `docs/MediClear_PRD_제출.md`
- PRD 결정 변경표: `docs/MediClear_PRD_결정_변경표.md` (A-07, A-11, A-12, C-05, C-10, D-03, D-04)
- 리서치: `docs/research/research-medi-clear-20261209140849.md`, `docs/research/research-medi-clear-foundation-20261209150358.md`
- 디자인 시스템: `docs/design/DESIGN.md`
- GitHub 이슈: smalljiny/medi-clear#1
