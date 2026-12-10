# MediClear Foundation

> 프로젝트 뼈대와 검증 게이트, Zod 도메인 스키마, 5개 언어 검수 문장 데이터와 채우기 함수, 디자인 토큰, 가명 예시 세트 10건을 제공하는 기반 모듈이다.

## Overview

후속 토픽 다섯 개(검사 엔진, 처방 입력, 정리·번역 API, 의료진 화면, 책자·환자 화면)가 공통으로 쓰는 기반이다. 후속 토픽은 이 문서의 계약을 바꾸지 않고 가져다 쓴다.

| 제공물 | 위치 | 주로 쓰는 후속 토픽 |
|--------|------|---------------------|
| 도메인 스키마와 타입 | `src/domain` | 전부 (`CheckResult`·`BookletCheck`는 검사 엔진, `Medication`은 처방 입력, `Sentence`·`BookletInput`은 정리·번역과 화면) |
| 검수 문장 데이터와 API | `src/data`, `src/phrases` | 검사 엔진(성분 조회·문장 코드), 처방 입력(단위·시간 칸 코드·성분 사전), 의료진 화면과 책자 화면(고정 문구·복용 문장) |
| 디자인 토큰과 글꼴 | `src/styles`, `src/main.tsx` | 의료진 화면, 책자·환자 화면 |
| 가명 예시 세트 | `fixtures/examples` | 모든 토픽의 검증 기준 |
| 검증 게이트 | `package.json` 스크립트, Vitest, Biome, `scripts/` | 모든 토픽 |

## Structure / Schema

### 폴더 구조

| 경로 | 내용 |
|------|------|
| `api/` | 서버리스 함수(`parse-text.ts`, `docs/specs/medi-clear-prescription.md`). 루트 `tsconfig.json`이 `api/tsconfig.json`을 참조한다 |
| `src/domain/` | Zod 스키마와 `z.infer` 타입 (`common`·`sentence`·`medication`·`booklet`·`check`, `index.ts`가 모두 재수출) |
| `src/data/ingredients.json` | 성분명 사전 (ATC 5단계 키, 17개 항목) |
| `src/data/i18n/{ko,en,zh,vi,th}.json` | 언어별 고정 문구·교육 문장·단위·시간 칸·식사 조건·진료과·복용 틀 |
| `src/phrases/` | 로더·검증·조회·채우기. 공개 API는 `index.ts`만 쓴다 |
| `src/styles/` | `tokens.ts`(토큰 단일 기준), `cssText.ts`(CSS 변수 변환), `contrast.ts`(대비율), `tokens.css`(생성 파일) |
| `src/app/` | 토큰·글꼴 적용 확인용 빈 앱 (`App`, `SampleText`) |
| `src/main.tsx` | 글꼴 CSS 10개와 `tokens.css`를 불러와 `:root`에 주입하고 앱을 렌더링한다 |
| `src/test/` | `setup.ts`(jest-dom 매처 등록), `entryImports.ts`(진입점 side-effect import 파서) |
| `scripts/` | `gen-tokens-css.ts`, `check-dist.ts`(+`checkDistLib.ts`), `tree-snapshot.ts`(+`treeSnapshotLib.ts`), `pdfjsAssets.ts`(pdfjs cMap·표준 글꼴 Vite 플러그인), `make-prescription-fixtures.ts`(예시 처방전 PDF 생성) |
| `fixtures/examples/ex01`–`ex10` | 예시 세트. 폴더마다 `memo.txt`(퇴원 교육 메모), `meds.json`(`Medication[]`, `source: "text"`) |
| `fixtures/examples/index.json` | 예시별 `{ id, dept, summary }` 10건 (진료과 `dept`는 `IM`·`GS`·`OS`·`OG`·`PED`·`NS`·`URO`·`CS`) |
| `fixtures/phrases/unknown-product.json` | 사전에 없는 성분이 든 `Medication[]` 2건 (미등재 제품명, 사전에 없는 `ingredientCode` `Z99ZZ99`) |

테스트는 대상 옆에 `*.test.ts(x)`로 둔다. 예외는 `fixtures/examples/examples.test.ts`다.

### npm 스크립트와 실행 환경

Node `^22.22.2 || ^24.15.0 || >=26.0.0`이 필요하다(`engines`, `.nvmrc`). 이 범위는 잠금 파일 의존성(`jsdom` 등)이 요구하는 범위와 같다. `.nvmrc`는 게이트 전체를 검증한 정확한 버전(`24.22.3`)으로 고정한다. `scripts/`와 `src/styles/{tokens,cssText}.ts`는 Node의 타입 제거로 직접 실행하므로 지울 수 있는 문법만 쓰고 import에 `.ts` 확장자를 붙인다(`erasableSyntaxOnly`, `allowImportingTsExtensions`).

| 스크립트 | 동작 |
|----------|------|
| `dev` | `vite` |
| `build` | `tsc -b && vite build` |
| `typecheck` | `tsc -b` (루트 `tsconfig.json`이 `tsconfig.app.json`(`src`, `fixtures`)과 `tsconfig.node.json`(`vite.config.ts`, `vitest.config.ts`, `scripts`), `api/tsconfig.json`(`api`)을 참조) |
| `lint` | `biome check .` (작은따옴표, 세미콜론 최소, 줄 너비 100, `docs`·`tokens.css` 제외) |
| `test` | `vitest run --coverage` |
| `tokens:css` | `src/styles/tokens.css` 생성 |
| `check:dist` | `build` 뒤 `dist/assets` 검사 |

### 도메인 스키마 (`src/domain`)

모든 TypeScript 타입은 `z.infer`로만 만든다. 스키마 이름은 `<Name>Schema`다.

| 스키마 | 필드 |
|--------|------|
| `Sentence` | `id: string`, `section: Section`, `ko: string`, `evidence: Evidence`, `kind: "phrase"\|"dose"\|"free"`, `code?: string`, `translated?: string`, `backTranslated?: string`, `aiTranslated: boolean`, `status: Status`, `reasons: Reason[]`, `translateState: "notNeeded"\|"ok"\|"forwardFailed"\|"backFailed"`, `confirmed: boolean` |
| `Evidence` | `{ type: "memo", lines: number[] }` \| `{ type: "checked", code: string }` \| `{ type: "prescription", medIndex: number }` (숫자는 0 이상 정수) |
| `Medication` | `productName: string`, `ingredientCode?: string`, `dose?: number`, `unitCode?: string`, `frequency?: number`, `slots: Slot[]`, `days?: number`, `freeText?: string`, `irregular: boolean`, `slotsDefaulted?: boolean`, `confirmed: boolean`, `manualFields: string[]`, `source: "krcore"\|"pdf"\|"text"`, `sourceText?: string` |
| `Slot` | `{ slot: "morning"\|"noon"\|"evening"\|"bedtime", mealCode?: string }` |
| `BookletInput` | `lang: "en"\|"zh"\|"vi"\|"th"`, `memo: string`, `wardPhone: string`, `dischargeDate: string`, `patientName?: string`, `nextVisit?: { date: string, time?: string, deptCode?: string }`, `allergies?: string`, `procedures?: string`, `checkedCodes: string[]`, `meds: Medication[]` |
| `CheckResult` | `target: { kind: "sentence", id: string } \| { kind: "med", index: number }`, `status: Status`, `reasons: Reason[]` |
| `BookletCheck` | `results: CheckResult[]`, `outputLocked: boolean`, `lockReasons: ("unconfirmed"\|"red"\|"noWardPhone"\|"missingTemplate")[]`, `missingTemplates: string[]` |
| `Reason` | `{ rule: RuleId, message: string, field?: string }` |
| `Status` | `"pass"` \| `"phrase"` \| `"yellow"` \| `"red"` (높은 순서 red > yellow > phrase > pass) |
| `Section` | `myMeds`·`myCondition`·`todo`·`dont`·`callIf`·`nextVisit` |

`RuleId`는 16개 값이다.

| 값 | 의미 |
|----|------|
| `R1`, `R2m`, `R2t`, `R2b`, `R3m`, `R3b`, `R4` | 빨강 규칙 |
| `Y1`–`Y6` | 노랑 규칙 (Y2는 임상 범위, Y3은 `slotsDefaulted`, Y4는 미등재 성분, Y6은 `irregular` 약) |
| `Y7` | 구절 노랑 (지시 대응 불명확, 지시 누락·추가 의심) |
| `DATA` | 문장 틀·데이터 누락 |
| `EXC` | 검사할 수 없는 경우 (검사 중 예외, 정규화할 수 없는 숫자) |

의미 보충.
- `slotsDefaulted`는 처방 입력이 복용 시점 없이 횟수별 기본 칸을 채웠을 때 `true`다.
- `Medication.confirmed`는 약 표 행의 확인 상태다.
- `BookletCheck.missingTemplates`는 문장·행에 속하지 않는 없는 틀 ID 목록이다.
- `CheckResult.status`는 `reasons` 중 가장 높은 등급이다(계산은 검사 엔진 책임).

**숫자·날짜 경계 규칙**: 스키마는 형식만 막는다. 임상 범위는 검사 엔진의 Y2가 판정하므로 스키마가 거부하지 않는다.

| 필드 | 스키마가 막는 것 | 스키마가 막지 않는 것 |
|------|------------------|----------------------|
| `dose` | 유한한 양수 (`NaN`·`Infinity` 거부) | 임상 용량 범위 |
| `frequency`, `days` | 1 이상 정수 | 횟수 1~4, 일수 1~90 (Y2) |
| `dischargeDate`, `nextVisit.date` | 달력에 실재하는 `YYYY-MM-DD` (`2026-02-30` 거부) | |
| `nextVisit.time` | `HH:MM` | |

### 언어 파일 (`src/data/i18n/<lang>.json`)

`<lang>`은 `ko`·`en`·`zh`·`vi`·`th`다. 최상위 키는 아래 7개이며 추가·누락은 모두 오류다.

| 키 | 내용 |
|----|------|
| `meta` | `{ lang, reviewed: boolean, sources: string[] }` (`lang`은 파일 언어이며 파일 이름의 언어와 같아야 한다, `sources`는 빈 배열 허용) |
| `fixed` | 책자 고정 문구. 중첩 객체를 점 경로로 펼친 43개 키 (아래) |
| `education` | 교육 문장 15개 코드 → 문장 |
| `units` | `TAB`·`CAP`·`PACK`·`ML` → 단위 이름 (en은 단수·복수 구분 없이 `tablet(s)` 형 한 가지) |
| `slots` | `morning`·`noon`·`evening`·`bedtime` → 시점 이름 |
| `meals` | `BEFORE_MEAL`·`WITH_MEAL`·`AFTER_MEAL`·`EMPTY_STOMACH` → 식사 조건 이름 |
| `departments` | `IM`·`GS`·`OS`·`OG`·`PED`·`NS`·`URO`·`CS` → 진료과 이름 |
| `templates` | 복용 틀 5개 (아래) |

`education` 코드 15개: `SWALLOW_WHOLE`, `WITH_WATER`, `MISSED_DOSE`, `NO_ALCOHOL`, `NO_DRIVING`, `NO_GRAPEFRUIT`, `GAP_DAIRY`, `NO_STOP`, `FINISH_ANTIBIOTIC`, `SEEK_CARE_NOW`, `DIZZY_SIT`, `CALL_IF_RASH`, `STORE_ROOM`, `STORE_FRIDGE`, `AWAY_CHILDREN`.

`fixed` 43개 키.

| 그룹 | 키 | 개수 |
|------|-----|------|
| `chapters` | `cover`, `myMeds`, `myCondition`, `todoDont`, `callIf`, `nextVisit`, `record`, `help`, `questions`, `emergency` | 10 |
| 최상위 | `disclaimer`, `aiBadge`, `aiNote`, `scanQr`, `langName` | 5 |
| `record` | `date`, `temperature`, `pain`, `dose` | 4 |
| `help` | `1345`, `danuri`, `119` 각각의 `name`, `hours` | 6 |
| `questions` | `q1`, `q2`, `q3` | 3 |
| `emergency` | `procedures`, `meds`, `allergies`, `wardPhone` | 4 |
| `menu` | `review`, `question`, `callIf`, `nextVisitMeds`, `emergency`, `help` | 6 |
| `patient` | `errorReissue`, `offline`, `toKorean`, `addCalendar`, `calendarTitle` | 5 |

`fixed` 키는 점·빈 문자열을 포함할 수 없고 최대 3단계다.

복용 틀과 자리 표시자 집합. 자리 표시자는 `{name}`(`name`은 `[a-z][A-Za-z0-9]*`) 형식만 쓴다.

| 틀 | 자리 표시자 | 쓰임 |
|----|-------------|------|
| `dose` | `dose` `unit` `freq` `slots` `meal` `days` | 모든 칸의 식사 조건이 같을 때 |
| `doseSlotMeals` | `dose` `unit` `freq` `slotMeals` `days` | 칸마다 식사 조건이 다를 때 |
| `doseNoMeal` | `dose` `unit` `freq` `slots` `days` | 모든 칸에 식사 조건이 없을 때 |
| `slotMeal` | `slot` `meal` | `{slotMeals}`의 한 칸 (예: en `{slot} {meal}`) |
| `listSep` | 없음 | 목록 구분자 (zh `、`, 나머지 `, `) |

`education`·`fixed` 문장과 `units`·`slots`·`meals`·`departments` 값에는 자리 표시자를 넣지 않는다(사전 값은 복용 문장과 화면에 그대로 들어간다).

### 계약 상수 (`src/phrases/schema.ts`)

판정 기준은 다른 언어 파일이 아니라 이 상수들이다.

| 상수 | 내용 |
|------|------|
| `LANG5` | `ko`, `en`, `zh`, `vi`, `th` (`Lang5` 타입) |
| `EDUCATION_CODES` | 위 15개 |
| `FIXED_KEYS` | 위 43개 점 경로 |
| `UNIT_CODES`, `MEAL_CODES`, `DEPARTMENT_CODES`, `SLOT_KEYS` | 위 코드 목록 |
| `TEMPLATE_KEYS` | `dose`, `doseSlotMeals`, `doseNoMeal`, `slotMeal`, `listSep` |
| `EXPECTED_PLACEHOLDERS` | 틀 이름 → 기대 자리 표시자 목록 (`TemplateKey`와 키가 어긋나면 타입 오류) |
| `LanguageFileSchema`, `LanguageFile` | strict Zod 스키마와 타입 (`meta`는 `META_KEYS`, 최상위는 `TOP_LEVEL_KEYS`, 영역별 키는 `SECTION_KEYS`) |

### 성분명 사전 (`src/data/ingredients.json`)

키는 ATC 5단계 코드(`^[A-Z]\d{2}[A-Z]{2}\d{2}$`)이고 값은 아래 모양이다. 모든 객체는 strict다.

| 필드 | 규칙 |
|------|------|
| `atc` | 항목 키와 같다 |
| `aliases.productNames` | 비어 있지 않은 문자열 1개 이상 |
| `aliases.ediCodes` | 문자열 배열 (v1 데이터 17개 항목 모두 빈 배열) |
| `names.ko` | 한국어 성분명 (의료진 화면·응급 카드용) |
| `names.inn` | 영문 국제일반명 (en·vi·th 표시) |
| `names.innZh` | WHO 공식 중국어 국제일반명 (zh 표시) |

정규화(모든 공백 제거 + NFC) 후 같은 제품명, 또는 같은 EDI 코드(문자 그대로)가 두 항목에 있으면 검증이 실패한다.

### 디자인 토큰 (`src/styles/tokens.ts`)

`tokens` 객체가 단일 기준이다. `tokens.css`는 여기서 생성하며 손으로 고치지 않는다.

| 그룹 | 키 | CSS 변수 접두어 |
|------|-----|-----------------|
| `colors` | `canvas`, `surface1`, `ink`, `inkMuted`, `hairline`, `controlBorder`, `primary`, `onPrimary`, `primaryPressed`, `redText`·`redBg`·`redBorder`·`dangerFill`, `yellowText`·`yellowBg`·`yellowBorder`, `passText`·`passBg`·`passBorder`, `phraseText`·`phraseBg` | `--color-` |
| `fonts` | `sans`, `mono` | `--font-` |
| `fontSizes` | `staffBody` 17px, `patientBody` 18px, `cardTitle` 24px, `subhead` 20px, `printBody` 12pt, `printTitle` 16pt | `--font-size-` |
| `lineHeights` | `body` 1.5 | `--line-height-` |
| `fontWeights` | `regular` 400, `emphasis` 600 | `--font-weight-` |
| `spacing` | `1`–`7`: 4, 8, 12, 16, 24, 32, 48px | `--spacing-` |
| `button` | `padding` | `--button-` |
| `touchTarget` | `min` 44px | `--touch-target-` |
| `focusRing` | `width` 2px, `color` | `--focus-ring-` |
| `radii` | `button`·`input`·`card` 0px, `badge` 2px | `--radius-` |

**CSS 변수 이름 규칙**: 객체 경로를 위에서 아래로 따라가며 각 키를 kebab-case로 바꿔 `-`로 잇는다. 맨 위 그룹은 위 표의 접두어로 바꾼다(`colors` → `color`). 숫자는 분리하지 않는다(`colors.surface1` → `--color-surface1`, `fontSizes.staffBody` → `--font-size-staff-body`, `focusRing.width` → `--focus-ring-width`). 값이 문자열·숫자인 잎만 변수가 된다.

**대비 쌍**: `tokens.ts`가 `textPairs`(글자/배경 12쌍, 4.5:1 이상)와 `nonTextPairs`(테두리·포커스 링/배경 4쌍, 3:1 이상)를 내보내고 `contrastRatio(fg, bg)`(`contrast.ts`)가 WCAG 상대 휘도로 계산한다. 쌍 목록은 CSS 변수가 되지 않는다.

| 목록 | 쌍 |
|------|-----|
| `textPairs` | ink/canvas, ink/surface1, inkMuted/canvas, inkMuted/surface1, onPrimary/primary, onPrimary/primaryPressed, primary/canvas(링크), redText/redBg, yellowText/yellowBg, passText/passBg, phraseText/phraseBg, onPrimary/dangerFill |
| `nonTextPairs` | controlBorder/canvas, controlBorder/surface1, focusRing/canvas, focusRing/surface1 |

**글꼴**: `@fontsource` 5개 패키지를 굵기 400·600만 자체 호스팅한다.

| 패키지 | 용도 |
|--------|------|
| `ibm-plex-sans` | 라틴·베트남어 |
| `ibm-plex-sans-kr` | 한국어 |
| `ibm-plex-sans-thai` | 태국어 |
| `noto-sans-sc` | 중국어 간체 |
| `ibm-plex-mono` | 고정폭 |

`--font-sans` 순서는 IBM Plex Sans, IBM Plex Sans KR, IBM Plex Sans Thai, Noto Sans SC, `sans-serif`다. 글꼴 CSS 10개(5 패키지 × 2 굵기)는 `src/main.tsx`가 불러온다.

## Behavior

### `src/phrases/index.ts` 공개 API

후속 토픽은 이 파일에서만 import한다. 아래 네 함수와 타입(`IngredientEntry`, `IngredientLookupResult`, `PhraseDataIssue`, `FillDoseResult`, `MissingField`, `LoadPhrasesResult`, `PhraseData`)이 공개 범위다.

| 함수 | 시그니처 | 반환 |
|------|----------|------|
| `loadPhrases` | `() => LoadPhrasesResult` | `{ ok: true, data: PhraseData }` \| `{ ok: false, errors: PhraseDataIssue[] }` |
| `phraseText` | `(lang: Lang5, code: string) => string \| undefined` | `education`의 문장. 그 언어가 검증에서 빠졌거나 코드가 없으면 `undefined` |
| `lookupIngredient` | `(med: Medication) => IngredientLookupResult` | `{ found: true, entry }` \| `{ found: false, ingredientUnknown: true, displayName: med.productName }` |
| `fillDose` | `(lang: Lang5, med: Medication) => FillDoseResult` | 아래 유니온 |

`FillDoseResult`:

| 반환 | 조건 |
|------|------|
| `{ ok: true, text }` | 모든 필드가 있고 코드가 사전에 있다 |
| `{ ok: false, reason: "missing", missing: MissingField[] }` | 필드 누락 또는 사전에 없는 코드 |
| `{ ok: false, reason: "irregular" }` | `med.irregular`가 `true` (Y6, 자유 용법 문장은 만들지 않는다) |

`MissingField`는 `dose`·`unitCode`·`frequency`·`slots`·`days`이며 이 순서로 모두 보고한다.

**호출자 계약**:
1. 먼저 `loadPhrases()`를 확인한다.
2. `ok: false`이면 `phraseText`·`lookupIngredient`·`fillDose`를 부르지 않고 `errors`로 출력을 차단한다(FR-19 처리는 의료진 화면 책임).
3. 깨진 데이터에서 공개 함수가 돌려주는 값은 방어 동작일 뿐이다. 특히 `ingredientUnknown: true`는 `loadPhrases().ok === true`일 때만 "사전에 없는 성분"을 뜻한다.

### 런타임 검증 (`loadPhrases`)

- 언어 파일 5개와 성분명 사전을 처음 쓸 때 한 번 검증하고 결과를 보관한다. 이후 호출은 같은 결과 객체를 돌려준다.
- 오류 항목은 `{ lang, path, message }`다. `lang`은 `"ko"|"en"|"zh"|"vi"|"th"|"ingredients"`, `path`는 점 경로(예: `templates.dose`, `fixed.help.119.name`)다. 점이 있거나 빈 키는 `["a.b"]` 형태로 표기한다.
- 6개 부분(언어 5 + 사전)을 각각 독립적으로 검증하고 오류를 한 목록으로 모은다. 언어 오류가 먼저(ko, en, zh, vi, th 순), 사전 오류가 뒤에 온다. 한 부분이 깨져도 나머지는 정상으로 남으며, `phraseText`·`fillDose`는 깨진 언어에서만 방어 동작을 한다. 같은 `(lang, path)`의 언어 파일 오류는 하나로 합친다.
- 언어 파일 판정 순서는 Zod 구조 → 파일 언어 일치(`meta.lang`이 검사 중인 언어와 다르면 `meta.lang` 오류) → 계약 대비 빠진 키·추가 키 → 틀별 자리 표시자 집합과 형식(`education`·`fixed`·`units`·`slots`·`meals`·`departments`의 자리 표시자 포함) → 빈 값(공백만 있는 문자열, 빈 배열, 빈 객체. `meta.sources` 빈 배열은 허용)이다. 판정 함수는 `checkLanguageFiles`(`consistency.ts`)이고 배포 전 테스트와 같다.
- 사전 판정 함수는 `validateIngredients`(`dictionary.ts`)다. ATC 형식, 키와 `atc` 일치, strict 객체, 정규화 후 별칭 중복을 본다.
- 원본 JSON 중복 키는 원본 텍스트가 필요하므로 배포 전 테스트(`findDuplicateKeys`)에서만 검사한다.

### 성분 조회 순서 (`lookupIngredient`)

앞 단계에서 찾으면 뒤 단계는 보지 않는다. 부분 일치는 하지 않는다.

1. `med.ingredientCode`가 사전의 ATC 키와 같으면 그 항목이다. 키에 없으면 다음 단계로 간다.
2. `med.productName`이 `^EDI\s+(\S+)$` 형식이면 잡은 코드를 `aliases.ediCodes`와 문자 그대로 비교한다. 없으면 3단계로 가지 않고 미등재다.
3. `productName`을 정규화(모든 공백 제거 + NFC)해 같은 정규화를 거친 `aliases.productNames`와 완전 일치시킨다.

사전 자체가 깨졌으면 빈 사전으로 보고 예외 없이 `found: false`를 돌려준다. 찾지 못한 결과를 노랑(Y4)으로 판정하는 것은 검사 엔진이다. 표시 언어는 zh는 `names.innZh`, en·vi·th는 `names.inn`, ko는 `names.ko`다(선택은 호출자가 한다).

### 복용 문장 채우기 (`fillDose`)

판정 순서: `irregular` → 그 언어가 검증에서 빠졌으면 `{ ok: false, reason: "missing", missing: [] }` → 채우기.

**누락 판정**
- `dose`·`frequency`·`days`가 `undefined`이면 해당 이름을 보고한다.
- `unitCode`가 없거나 `units`에 없으면 `unitCode`를 보고한다.
- `slots`가 빈 배열이거나, 칸 이름이 `slots`에 없거나, `mealCode`가 `meals`에 없으면 `slots`를 보고한다.

**칸 순서**: `slots` 배열 순서와 무관하게 morning → noon → evening → bedtime 순으로 쓴다.

**틀 선택**: 칸들의 `mealCode` 값 집합 크기로 정한다. 번역 문자열이 아니라 코드로 비교하므로, 서로 다른 코드의 번역이 같아도 `doseSlotMeals`를 쓴다.

| 조건 | 틀 |
|------|-----|
| 모든 칸에 `mealCode` 없음 | `doseNoMeal` (`{slots}` = 칸 이름을 `listSep`으로 연결) |
| 모든 칸의 `mealCode`가 같음 | `dose` (`{slots}` 연결, `{meal}` 하나) |
| 칸마다 다름 (일부만 있는 경우 포함) | `doseSlotMeals` (`{slotMeals}` = 칸마다 `slotMeal` 틀로 채운 `"{slot} {meal}"`을 `listSep`으로 연결, 식사 조건이 없는 칸은 칸 이름만) |

**숫자 표기 (`formatDecimal`)**: `dose`·`freq`·`days`는 모든 언어에서 ASCII 십진 표기다. `String(n)`을 기준으로 하고 지수 표기만 소수점을 옮겨 0을 채운다. 반올림·자릿수 제한·천 단위 구분자·언어별 숫자 치환은 없다.

| 입력 | 출력 |
|------|------|
| `1` | `1` |
| `1e-7` | `0.0000001` |
| `1e21` | `1000000000000000000000` |
| `0.1 + 0.2` | `0.30000000000000004` |

`{name}` 치환은 값 안의 `{`를 다시 해석하지 않으며, 값이 없는 자리 표시자는 그대로 남는다.

### 토큰 생성과 동기화

- `npm run tokens:css`가 `tokens.ts`를 `cssText.ts`의 `toCssText`로 변환해 `src/styles/tokens.css`를 쓴다. 첫 줄은 `TOKENS_CSS_HEADER` 주석이고 본문은 `:root { ... }`다.
- 변환은 객체 순서(정수 모양 키가 오름차순으로 먼저)를 따른다. 값이 문자열·숫자가 아닌 잎, 허용 밖 이름, 값 안의 `;`·`{`·`}`·줄바꿈, 이름 중복은 예외를 던진다.
- `tokens.css.test.ts`가 커밋된 `tokens.css`가 생성 결과와 다르면 실패한다. `tokens.ts`를 바꾸면 `npm run tokens:css`를 실행해 `tokens.css`를 함께 커밋한다.
- `fonts.test.ts`는 `src/main.tsx`가 토큰의 글꼴 5개 패키지를 굵기 400·600으로만 정확히 불러오는지 본다.

### 빌드 산출물 검사 (`check:dist`)

`npm run build` 뒤 `npm run check:dist`를 실행한다. `dist/assets`가 없으면 stderr에 안내하고 exit 1이다.

- CSS의 모든 토큰 변수가 `tokens.ts`와 같은 값으로 있는지 본다. 값은 소문자화·공백 제거·3자리 hex 확장 후 비교하며, 같은 변수를 다른 값으로 다시 선언해도 불일치다.
- `.woff2`가 5개 패키지 × 굵기 400·600마다 1개 이상 있고, 다른 굵기나 분류되지 않는 파일이 없는지 본다.
- 문제가 있으면 항목별로 stderr에 쓰고 exit 1, 통과하면 stdout에 통과 메시지를 쓴다.

### 변경 범위 스냅숏 (`tree-snapshot`)

작업 트리 내용(git 인덱스와 작업 트리의 경로별 blob 해시)을 저장하고 비교해 변경 범위를 검사한다.

```bash
node scripts/tree-snapshot.ts save <out.json>
node scripts/tree-snapshot.ts diff <start.json> <end.json> --allow <regex>
```

- `save`: 출력 경로가 git 무시 경로가 아니면 거부한다(스냅숏이 자기 자신을 변경으로 잡기 때문). 무시 경로 예: `docs/_local/active/<topic>/`.
- `diff`: 변경 목록 전체를 `kind path`로 stdout에 쓰고, `--allow` 정규식 밖의 변경이 있으면 따로 stderr에 쓰고 exit 1이다. 인자 오류·읽기 오류는 exit 2다.

### 테스트와 커버리지 게이트

`npm test`(`vitest run --coverage`)는 아래 두 프로젝트를 실행한다.

| 프로젝트 | 환경 | 대상 |
|----------|------|------|
| `dom` | jsdom | `src/**/*.test.{ts,tsx}`, `fixtures/**/*.test.ts` |
| `node` | node | `scripts/**/*.test.ts`, `api/**/*.test.ts` |

- 모든 테스트가 `src/test/setup.ts`로 jest-dom 매처를 등록한다.
- 커버리지는 v8, 대상은 `src/**/*.{ts,tsx}`와 `api/**/*.ts`(`src/main.tsx`, `src/test/**`, 테스트 파일 제외)다. lines·functions·branches·statements 모두 80% 미만이면 실패한다. `scripts/`는 커버리지 대상이 아니다.
- 데이터 검증 테스트: 5개 언어 키 집합이 계약과 일치, 틀별 자리 표시자 집합 일치, 빈 값 0, 원본 JSON 중복 키 0, `education` 코드 집합 = 15개.
- 예시 세트 테스트(`fixtures/examples/examples.test.ts`): 10개 폴더 구성, `meds.json`의 `MedicationSchema` 통과, 정기 복용 약의 필드 완비와 칸 수 = `frequency`, 필요시 약의 `irregular`, 처방 유형 다양성(횟수 1·2·3·4, 칸마다 다른 식사 조건, 식사 조건 없는 약, 필요시 약), 개인정보 부재, `index.json`과 폴더 집합 일치.
- 5개 언어 × 예시 세트의 정기 복용 약을 `fillDose`로 채웠을 때 남은 `{자리}`가 0개인지, `irregular` 약이 `{ ok: false, reason: "irregular" }`인지, `unknown-product.json`이 `ingredientUnknown: true`인지 확인한다.

## Constraints

**공개 함수 계약**
- `loadPhrases`·`phraseText`·`lookupIngredient`·`fillDose`는 어떤 데이터 상태에서도 예외를 던지지 않는다. 오류는 반환 값으로만 알린다. 오류 클래스나 판별 함수는 없다.
- 이 보장은 `med`가 `MedicationSchema`를 통과한 값이고 `lang`이 문자열일 때다. 스키마를 거치지 않은 값(`null`·`undefined` 같은 `med`, `NaN`이나 음수 `dose`)은 막지 않는다. 그런 `med`는 TypeError를 낼 수 있고, 숫자는 그대로 문장에 들어간다. 호출자는 `MedicationSchema.parse`를 거친 값을 넘긴다.
- 프로토타입 키(`toString`, `__proto__` 등)는 조회 값으로 잡히지 않는다(자체 키만 인정).

**정적 데이터 변경**
- 코드 목록(교육 코드, 단위, 식사 조건, 진료과, 시간 칸, `fixed` 키, 틀 이름)을 바꿀 때는 `src/phrases/schema.ts`의 계약 상수와 5개 언어 파일을 함께 고친다. 한쪽만 고치면 `loadPhrases`가 `ok: false`를 돌려준다.
- 5개 언어 파일은 모두 `meta.reviewed: false` 초안이다. 데모 전에 원어민·약사 검수가 필요하며, 검수 후에만 `true`로 바꾼다. th는 검증된 참고 번역이 없어 `meta.sources`가 빈 배열이고 원어민 검수가 1순위다.
- `ingredients.json`의 EDI 코드는 v1 데이터 17개 항목 모두 빈 배열이다. EDI 분기는 테스트 사전 픽스처(`src/phrases/__fixtures__/test-ingredients.json`)로만 검증한다. 확인한 EDI 코드만 넣는다.
- 성분명 사전 범위는 예시 세트 10건 처방의 성분 전부다. 예시 세트에는 미등재 제품을 넣지 않는다(미등재 사례는 `fixtures/phrases/unknown-product.json`).
- en 복용 틀은 PRD 문구를 그대로 쓰므로 값이 1일 때 `1 times`, `1 days`로 출력된다. 단수·복수 처리는 없다.
- 예시 세트는 가명이며 이름·등록번호를 넣지 않는다. 오류를 넣은 판은 검사 엔진 토픽이 이 세트를 바탕으로 만든다.

**프로젝트 설정**
- `api/tsconfig.json`은 루트 `tsconfig.json`의 `references`에 들어 있다(`tsBuildInfoFile`은 `node_modules/.tmp/`). 새 API 토픽은 같은 폴더에 함수를 더한다.
- `vite.config.ts`는 `react()`와 `pdfjsAssetsPlugin()`을 쓴다. 플러그인은 빌드 때 `pdfjs-dist`의 `cmaps`·`standard_fonts`를 `dist/pdfjs/`에 복사하고 개발 서버에서 같은 경로로 내준다(`check:dist`는 `dist/assets`만 검사).
- `tokens.ts`·`cssText.ts`는 다른 모듈을 import하지 않는다(생성 스크립트가 Node 타입 제거로 직접 불러온다).

**알려진 한계**
- 노랑 상태 테두리(`yellowBorder` `#F1C21B`)는 흰 배경 대비 약 1.68:1이라 3:1에 못 미치며 `nonTextPairs`에 없어 대비 테스트가 검사하지 않는다. 노랑 테두리를 비글자 요소의 유일한 구분 수단으로 쓰면 대비 기준을 충족하지 못한다(`tokens.ts` 주석: 노랑 테두리색은 글자색으로 쓰지 않는다).
- `loadPhrases()`가 돌려주는 메모이즈된 데이터는 깊은 동결(deep freeze)이 아니다. 호출자는 `data`를 변경하지 않는다(`readonly` 타입으로만 보호된다).
- `.gitignore`는 `.env`만 제외하고 `.env.*`(예: `.env.local`)는 제외하지 않는다. `.env.*` 파일을 만들면 커밋하지 않도록 주의한다.
