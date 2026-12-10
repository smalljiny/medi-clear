# Implementation Plan: medi-clear-prescription

## Overview
PRD FR-03(KR Core 파일)·FR-04(처방전 PDF·붙여 넣은 텍스트) 처방 입력을 `src/prescription/`과 서버리스 함수 `api/parse-text.ts`로 만든다. 세 입력 경로가 같이 쓰는 변환(단위·복용 시점·자유 용법 Y6)을 먼저 만들고, 그 위에 KR Core 파서(AI 없음) → 개인정보 줄 제거 → `/api/parse-text` 계약·함수 → 텍스트 경로 클라이언트 → PDF 글자 추출 순서로 올린다. 마지막으로 Playwright로 예시 처방전 PDF 2종을 만들고, `sample.pdf` → 글자 추출 → 개인정보 줄 제거 → (mock OpenAI) `/api/parse-text` → 약 표까지 한 번에 확인하는 테스트로 P3~P5를 고정한다. 모든 결과 `Medication`은 foundation `MedicationSchema`로 검증한 뒤 돌려주고, 함수는 입력을 바꾸지 않는다. 검사 엔진 토픽(medi-clear-check-engine)과 병렬로 구현하므로 새 파일은 `src/prescription/`, `api/`, `fixtures/krcore/`, `fixtures/prescriptions/`, `scripts/make-prescription-fixtures.ts`로 한정하고, 고치는 공유 파일은 3개(아래 "공유 파일 충돌 지점")를 두 Story에만 둔다.

## Spec Reference
> Based on: `docs/_local/active/medi-clear-prescription/spec.md`
> 리뷰 결정: `docs/_local/active/medi-clear-prescription/spec-decisions.md` (결정 행 없음)
> 의존성 분석: 생략됨(main checkout에 node_modules 없음). 아래 "현재 코드 확인" 절은 파일을 직접 읽어 확인한 결과다.
> 함께 읽은 문서: 원본 스펙 `docs/_local/backlog-split/medi-clear/spec.md` §3.2·§3.4(복용 시점 변환표·입력 파일 계약), `docs/specs/medi-clear-foundation.md`, 리서치 `docs/research/research-medi-clear-prescription-20261209154704.md`, 변경표 `docs/MediClear_PRD_결정_변경표.md`(D-01·A-08·A-14·C-14)

## Implementation Notes

### 현재 코드 확인 (foundation, develop 병합본)
- `src/domain/medication.ts`의 `MedicationSchema`: `productName: string`, `ingredientCode?`, `dose?`(유한 양수), `unitCode?: string`, `frequency?`·`days?`(1 이상 정수), `slots: {slot, mealCode?}[]`, `freeText?`, `irregular: boolean`, `slotsDefaulted?: boolean`, `confirmed: boolean`, `manualFields: string[]`, `source: "krcore"|"pdf"|"text"`, `sourceText?`. spec 가정과 같다. **`src/domain`은 고치지 않는다.**
- `src/phrases/index.ts` 공개 API: `loadPhrases()`, `phraseText()`, `lookupIngredient(med)`, `fillDose()`. `UNIT_CODES`(`TAB`·`CAP`·`PACK`·`ML`), `MEAL_CODES`(`BEFORE_MEAL`·`WITH_MEAL`·`AFTER_MEAL`·`EMPTY_STOMACH`), `SLOT_KEYS`는 `src/phrases/schema.ts`에만 있고 `index.ts`가 내보내지 않는다. foundation 계약("후속 토픽은 `index.ts`에서만 import")을 지키기 위해 `src/prescription`은 `schema.ts`를 import하지 않고, 출력 코드가 언어 파일 키에 들어 있는지를 테스트에서 `loadPhrases().data.languages.ko.units`·`.meals` 키와 비교해 고정한다. **`src/phrases`는 고치지 않는다.**
- ko 언어 파일 값: `units` TAB=정, CAP=캡슐, PACK=포, ML=mL / `meals` BEFORE_MEAL=식전, WITH_MEAL=식사와 함께, AFTER_MEAL=식후, EMPTY_STOMACH=공복.
- 예시 세트의 `irregular: true` 약(ex03·ex06·ex08)은 `slots: []`이다. 처방 파서도 같은 모양으로 만든다(G6).
- Vitest: `dom` 프로젝트(jsdom)가 `src/**/*.test.{ts,tsx}`·`fixtures/**/*.test.ts`를, `node` 프로젝트가 `scripts/**/*.test.ts`를 돈다. `api/**`는 어느 프로젝트에도 없다. 커버리지 대상은 `src/**`뿐이다.
- `api/tsconfig.json`은 있으나 루트 `tsconfig.json` `references`에 없다(foundation 문서: "첫 API 토픽이 reference를 추가"). `include: ["**/*.ts"]`라 `.ts` 파일이 0개인 상태에서 reference를 더하면 `tsc -b`가 "No inputs were found"로 실패한다 → reference는 `api/parse-text.ts`를 만드는 Story에서 더한다.
- `package.json`에 `pdfjs-dist`·Playwright가 **없다**. spec §4 "Playwright는 이미 쓰는 도구"와 다르다(아래 S2).
- `vercel.json`이 없다. 배포 번들링(Vercel 함수가 `src/` 파일을 import)은 이 토픽에서 검증하지 않는다(위험 표 참조).

### spec과 실제 코드의 차이 (구현은 아래로 한다 — 변경표 반영 후보)
| ID | 차이 | 이 계획의 처리 | 변경표 |
|----|------|----------------|--------|
| S1 | spec §3.2 단위 표의 출력값(`tablet`·`capsule`·`mL`·`mg`·`g`·`packet`·`drop`)과 같은 절의 계약 "`unitCode` 목록은 foundation 언어 파일 `units` 키와 같다"가 서로 맞지 않는다. 실제 `units` 키는 `TAB`·`CAP`·`PACK`·`ML` 4개다 | 구속력 있는 계약(언어 파일 키와 같음)을 따른다: `{tbl}`·정·알→`TAB`, `{cap}`·캡슐·캅셀→`CAP`, mL·ml·밀리리터→`ML`, 포·`{packet}`→`PACK`. `mg`·`g`·방울·`{drop}`은 언어 파일에 키가 없으므로 **비운다**(검사 엔진 Y1, 의료진이 고침). 언어 파일에 없는 코드를 넣으면 검사 엔진이 `DATA`(출력 잠금, [고치기]로 못 풂)로 판정하므로(check-engine 계획 G9) 비우는 쪽이 안전하다. `mg`·`g`·방울을 지원하려면 foundation `UNIT_CODES`와 5개 언어 파일을 함께 고쳐야 하며 이 토픽 범위 밖이다 | **추가 필요**: "처방 단위 mg·g·방울은 언어 파일 단위 코드가 없어 비움(노랑 Y1). 코드 추가는 언어 파일 검수와 함께" |
| S2 | spec §4 "Playwright는 이미 쓰는 도구라 라이브러리를 더하지 않는다" — 실제로는 의존성에 없다 | `@playwright/test`를 devDependency로 더한다(e2e 토픽이 같은 패키지를 그대로 쓸 수 있게 `playwright`가 아닌 `@playwright/test`). 예시 PDF 생성에만 쓰고 테스트 실행에는 필요 없다. 브라우저는 개발자가 `npx playwright install chromium`으로 한 번 받는다 | 불필요(구현 도구, PRD 무관). spec 문구 정정만 `/flow-docs`에서 |
| S3 | spec §3.1 모듈 표에 없는 파일 2개가 필요하다 | `src/prescription/parseTextContract.ts`(클라이언트·서버가 같이 쓰는 `/api/parse-text` 요청·응답 Zod 스키마와 10,000자 상한), `src/prescription/fromTextRow.ts`(응답 행 → `Medication` 변환과 글자 숫자 읽기). 모듈 표의 역할 분담은 그대로다 | 불필요 |
| S4 | `koreanUsageToSlots`의 낱말 목록(spec §3.1)에 «공복»·«자기 전»이 없다. 예시 세트 ex10은 «아침 공복», ex04·ex05는 «자기 전»을 쓴다 | spec 목록만 인식한다(«공복»은 식사 조건 없음, «자기 전»은 시점 아님 → 시점을 못 읽으면 기본 칸 + `slotsDefaulted`, 노랑 Y3). 예시 PDF는 이 두 낱말을 쓰지 않는다 | **추가 후보**: "PDF·텍스트 용법 낱말에 «공복»(EMPTY_STOMACH)·«자기 전»(bedtime)을 더할지" |

### 계약 빈 곳 결정 (spec이 정하지 않은 내부 동작)
| ID | 내용 | 결정 |
|----|------|------|
| G1 | 복수 `when` 값에 특정 칸 값과 끼니 미지정 값·알 수 없는 값이 섞인 경우 | 값이 **모두** 특정 칸 값(`MORN`·`ACM`·`CM`·`PCM`·`NOON`·`ACD`·`CD`·`PCD`·`EVE`·`ACV`·`CV`·`PCV`·`HS`)이면 값 순서대로 칸을 만든다(같은 칸 중복은 그대로 둔다 → 검사 엔진 Y3). 그 밖(끼니 미지정 `AC`·`C`·`PC`, 알 수 없는 값, `timeOfDay`가 하나라도 있음, `when` 없음)은 횟수별 기본 칸 + `slotsDefaulted: true`. 이때 `when`이 끼니 미지정 값만이고 식사 조건이 한 가지면 기본 칸 **모두**(4회의 bedtime 포함, 원본 스펙 §3.4 표 문구 그대로)에 그 식사 조건을 넣고, 그 밖이면 식사 조건 없음 |
| G2 | 기본 칸을 정할 수 없는 경우(횟수 없음, 횟수 0 또는 5 이상) | `slots: []`, `slotsDefaulted: false`. 빈 칸·범위 밖 횟수는 검사 엔진 Y1·Y2가 판정한다 |
| G3 | `slotsDefaulted` 출력 | 세 경로 모두 항상 boolean으로 둔다(기본 칸을 쓴 행만 `true`). 기대 약 표 비교가 결정적이 되도록 |
| G4 | KR Core 횟수의 주기 판정 | `periodUnit === "d"`이고 `period`가 1이거나 없으면 하루 횟수로 `frequency`. `periodUnit`이 있고 `d`가 아니거나 `period > 1`이면 `irregular: true`(spec §3.2), 이때 `frequency`는 비운다(하루 횟수가 아님). `periodUnit` 자체가 없으면 `frequency`를 비운다(Y1, 자유 용법으로 보내지 않음). 최종 리뷰 수정: `dosage.text`(NFKC 후)에 자유 용법 낱말(«필요시»·«통증 시» 등)이 있으면 `asNeeded*`가 없어도 `irregular: true` |
| G5 | 1회량·일수 | `doseAndRate[0]`만 본다. `doseQuantity.value`가 유한 양수면 `dose`. `doseRange`면 `dose`를 비우고 `irregular`. 일수는 `expectedSupplyDuration`의 `code === "d"`(없으면 `unit === "d"`)이고 값이 1 이상 정수일 때만. `dosageInstruction`이 여러 개면 첫 항목으로 값을 만들고 `freeText`·`sourceText`에는 모든 `text`를 줄로 잇는다 |
| G6 | 자유 용법 행의 칸 | `irregular: true` 행은 `slots: []`, `slotsDefaulted: false`(예시 세트 모양과 같음, Y6가 시간표 대신 자유 문장을 쓴다) |
| G7 | 자동 `freeText`의 단위 글자 | `unitCode`가 매핑되면 ko 언어 파일의 단위 이름(TAB→정), 아니면 입력 단위 글자(`doseRange.low.unit` 또는 PDF `unitText`) 그대로. `low`·`high`·단위 글자 중 하나라도 없으면 만들지 않는다. 주기 문장 «{period}{일·주·개월}마다 {frequency}회»(최종 리뷰 사용자 결정: `period 1`·`d`이면 «1일 {frequency}회»)는 `periodUnit`이 `d`·`wk`·`mo`이고 `period`·`frequency`가 있을 때만. 필요시(`asNeeded*`)만 있고 용법 원문이 없으면 비운다(검사 엔진 Y1) |
| G8 | `parseKrCore` 입력과 실패 | 문자열이면 `JSON.parse`(실패 → `{ok:false, reason:"notJson"}`), 객체가 아니면 `notJson`. 최상위가 `MedicationRequest`도 `Bundle`도 아니거나 `MedicationRequest`가 0개면 `noMedicationRequest`. 항목 실패 `errors: {index, reason}[]`의 `index`는 문서 순서로 센 `MedicationRequest` 0부터 인덱스, `reason`은 `"invalidStructure"`(필드 타입이 틀림, 예 `dosageInstruction`이 배열이 아님) 또는 `"invalidMedication"`(만든 행이 `MedicationSchema`를 통과하지 못함) |
| G9 | 제품명·참조 | 원본 스펙 §3.4 출처 순서(`medicationCodeableConcept.text` → `coding[].display` → 참조 `Medication.code.text` → `coding[].display` → HIRA EDI 코드만 있으면 `"EDI <코드>"`). 참조를 파일 안에서 찾지 못하거나 이름이 전혀 없으면 행은 남기고 `productName: ""`(검사 엔진 Y1). `Patient`·`subject`는 읽지 않는다 |
| G10 | 성분 조회 | 성분 확장을 `medicationCodeableConcept.extension` → `MedicationRequest.extension` → 참조 `Medication.ingredient[].itemCodeableConcept` 순으로 보고, **성분 항목이 하나라도 있는 첫 위치**가 그 행의 성분 목록이다. 항목이 정확히 1개이고 그 코딩 중 ATC(`http://www.whocc.no/atc`) 코드가 있으면 후보. 후보로 `lookupIngredient({...행, ingredientCode: 후보})`를 불러 `found && entry.atc === 후보`일 때만 `ingredientCode`를 넣는다(제품명으로 우연히 찾은 결과를 쓰지 않음). 확장 URL·값 필드는 리서치에서 받은 공식 예시 02 JSON과 같게 둔다(구현 시 예시 JSON으로 확인) |
| G11 | `sourceText` (KR Core) | 결과의 `sourceText` = 모든 `MedicationRequest`의 `dosageInstruction[].text`를 문서 순서로 `\n` 연결. 각 행의 `Medication.sourceText` = 그 행의 `text` 연결(없으면 생략) |
| G12 | PDF·텍스트 응답 행 → `Medication` | `productName` 앞뒤 공백 제거. `doseText`: «1~2»·«1-2» 범위면 `irregular`(판정·읽기는 `irregular.ts`의 `matchRange` 하나를 씀, 분수가 끼면 범위가 아님), 아니면 숫자가 정확히 하나일 때만(S7 리뷰) 그 숫자를 `dose`, 숫자 뒤 글자를 `unitText`가 없을 때의 단위 글자로 쓴다. `frequencyText`: «1일 n회» → n, «QD·BID·TID·QID»(대소문자 무시) → 1~4, 숫자가 하나뿐이면 그 숫자, 그 밖은 비움. `daysText`: 숫자가 하나뿐이고 1 이상 안전 정수이며 숫자 뒤가 비었거나 «일»이면 `days`(«2주»·«1개월»은 비움, 최종 리뷰). `usageText`와 `frequencyText`로 자유 용법 낱말(횟수 칸에서 잡히면 `frequency`를 비움, 최종 리뷰)(«필요시»·«prn»·«통증 시»·«열날 때»·«격일»·«주 n회»·«n일마다») 판정과 `koreanUsageToSlots`. PDF·텍스트 행에는 `ingredientCode`를 넣지 않는다(성분 조회는 검사 엔진·화면이 제품명으로 한다). 모든 행의 `sourceText` = 지운 뒤 전체 텍스트(spec §3.1) |
| G13 | `koreanUsageToSlots` 칸별 식사 조건 | 시점 낱말(«아침»→morning, «점심»→noon, «저녁»→evening, «취침 전»(공백 무시)→bedtime)을 나온 순서로 칸으로 만든다. 각 칸의 식사 조건은 그 시점 낱말부터 다음 시점 낱말 앞까지에 나온 식사 낱말(«식전»→BEFORE_MEAL, «식후»→AFTER_MEAL, «식사와 함께»→WITH_MEAL). 칸 구간에 없고 글 전체의 식사 조건이 한 가지면 그 값(bedtime 제외). 시점 낱말이 없으면(«매 식후» 포함) 기본 칸 + `slotsDefaulted: true`, 식사 조건이 한 가지면 기본 칸 모두에 넣는다(G1과 같은 규칙) |
| G14 | `/api/parse-text` 세부 | 웹 표준 `export async function POST(request: Request): Promise<Response>`(Vercel Node 런타임 형식, 새 의존성 없음). OpenAI는 `fetch`로 Chat Completions(`response_format: {type: "json_object"}`)를 직접 부른다(`openai` SDK를 더하지 않음 → `package.json` 변경 최소). 테스트용으로 `createParseTextHandler({ fetchImpl, env })`를 내보내고 `POST`는 기본값으로 묶는다. 길이는 코드 포인트 수(`Array.from(text).length`), 빈 입력은 `trim()` 후 0자. 본문이 JSON이 아니거나 스키마 밖이면 400. `OPENAI_API_KEY`·`OPENAI_MODEL` 중 하나라도 없으면 500 일반 문구(값·이름을 응답에 넣지 않음). OpenAI가 2xx가 아니거나 네트워크 실패면 재요청 없이 502(자동 재시도는 #4). `content`가 JSON이 아니거나 스키마 밖이면 1번 다시 요청, 또 틀리면 502. 모델에는 줄마다 `n: ` 번호(1부터)를 붙여 보내고 `line`은 그 번호다. 요청 본문·모델 응답을 로그로 남기지 않는다(`console.*` 호출 없음) |
| G15 | `parsePrescriptionText` 상태 매핑 | 400 → `badRequest`, 502 → `aiFailed`, `fetch` 예외 → `network`. 그 밖의 2xx 아닌 응답(500 등)과 2xx인데 응답이 스키마 밖이거나 행이 `MedicationSchema`를 통과하지 못하면 `aiFailed`. 예외를 던지지 않는다 |
| G16 | `extractPdfText` 구조 | `extractPdfText(file, loader = defaultPdfLoader)`. 기본 로더는 `pdfjs-dist`를 동적 import하고 워커는 `pdfjs-dist/build/pdf.worker.min.mjs?url`로 지정한다. 테스트는 로더를 주입한다(가짜 문서 객체, 또는 Node 환경에서 `pdfjs-dist/legacy/build/pdf.mjs`). 기본 로더는 `cMapUrl`·`cMapPacked`·`standardFontDataUrl`(`BASE_URL` + `pdfjs/…`, Vite 플러그인 `scripts/pdfjsAssets.ts`가 복사·서빙)과 `isEvalSupported: false`·`enableXfa: false`를 준다(최종 리뷰 H4). 파일 20MB·50쪽 상한. 줄 만들기는 순수 함수 `groupTextItems(items)`로 분리: y(`transform[5]`) 내림차순으로 2pt 이내끼리 한 줄, 줄 안은 x(`transform[4]`) 오름차순으로 잇되, 앞 조각 끝(`transform[4] + width`)과 다음 조각 시작의 간격이 글자 높이의 0.15배 미만이면 공백 없이, 그 밖이면 `" "`로 잇는다(G18), 쪽 사이는 `\n`. 글자 수 판정은 모든 조각 `str`의 공백 아닌 글자 수 합 < `pageCount × 20`이면 `notTextPdf`. 열기·`getTextContent` 예외는 `unreadable` |
| G17 | PDF 테스트 환경 | jsdom의 `File`·`Blob`은 `arrayBuffer` 지원이 버전마다 다르므로, `pdf.ts`와 예시 PDF 테스트 파일은 첫 줄에 `// @vitest-environment node`를 둔다(`vitest.config.ts`를 고치지 않고 파일 단위로 환경 지정) |
| G18 | PDF 조각 잇기 (S11 중 사용자 결정) | 예시 PDF는 fontsource 글꼴을 유지한다. 조각 글꼴 때문에 pdfjs가 «노바스크정»을 «노 바 스 크정»처럼 나눠 꺼내므로, G16의 줄 안 연결을 간격 기준으로 바꾼다. S10은 이미 `" "` 연결로 구현돼 있어 S12 T12.0에서 고친다 |

### PRD 준수와 변경표
PRD와 다른 새 결정은 S1(단위 mg·g·방울 비움)과 S4(용법 낱말 «공복»·«자기 전» 미인식) 두 건이다. 둘 다 PRD 문구 자체가 아니라 spec·foundation 데이터의 빈 곳이지만, 의료진 화면에 노랑이 더 뜨는 동작 차이가 있어 `docs/MediClear_PRD_결정_변경표.md`에 행을 더할 후보로 표시한다. 변경표 편집은 사용자가 결정한 뒤에 하며 이 계획의 Story에는 넣지 않는다. 복합제(A-14), 개인정보 줄 제거·스캔 판정(C-14), KR Core 경로(D-01), 자유 용법(A-08)은 이미 변경표에 있다. G1~G17은 PRD가 정하지 않은 내부 계약이다.

### 공유 파일 충돌 지점 (병렬 토픽과의 병합 위험)
| 파일 | 바꾸는 Story | 변경 내용 (최소) | 위험·이유 |
|------|--------------|------------------|-----------|
| `package.json` | Story 1 | `dependencies`에 `pdfjs-dist`, `devDependencies`에 `@playwright/test` 두 줄만. 스크립트는 더하지 않는다(생성기는 `node scripts/make-prescription-fixtures.ts`로 직접 실행) | check-engine 계획은 `package.json`을 고치지 않는다 → 그 토픽과는 충돌 없음. 다른 후속 토픽(#4 등)이 같은 블록에 의존성을 더하면 줄 단위 충돌 가능 — 알파벳 순서 자리에 넣어 해소를 쉽게 한다 |
| `package-lock.json` | Story 1 | `npm install`이 만든 결과 그대로 | 병렬 토픽이 의존성을 바꾸면 충돌. 해소는 손으로 합치지 않고 병합 후 `npm install`로 다시 만든다 |
| `tsconfig.json`(루트) | Story 8 | `references`에 `{ "path": "./api/tsconfig.json" }` 한 항목 | check-engine은 고치지 않는다. foundation 문서가 "첫 API 토픽이 추가"로 정해 둔 변경. #4(pipeline)도 API 토픽이라 같은 줄을 더하려 할 수 있음 → 먼저 병합된 쪽을 따른다 |
| `vitest.config.ts` | Story 8 | `node` 프로젝트 `include`에 `'api/**/*.test.ts'`, `coverage.include`에 `'api/**/*.ts'` | check-engine은 고치지 않는다. `api/` 코드를 테스트·커버리지 게이트에 넣으려면 피할 수 없다 |

`api/tsconfig.json`(foundation이 만든 빈 자리, 이 토픽이 첫 사용자)은 Story 8에서 `tsBuildInfoFile`만 더한다 — 다른 토픽이 아직 쓰지 않는 파일이라 충돌 위험이 낮다.

고치지 않는 파일: `src/domain/**`, `src/phrases/**`, `src/data/**`, `fixtures/examples/**`(기존·새 파일 모두), `src/check/**`, `src/data/negation.ko.json`, `vite.config.ts`, `biome.json`, `tsconfig.app.json`, `tsconfig.node.json`. 각 Story의 완료 기준에 `git diff --name-only`로 바뀐 경로가 그 Story의 허용 목록 안인지 확인하는 항목을 둔다.

### 위험과 대응
| 위험 | 대응 |
|------|------|
| `pdfjs-dist`의 Node(legacy) 빌드가 선택 의존성 `@napi-rs/canvas`를 설치하거나 경고를 낸다 | 글자 추출만 쓰므로 canvas가 없어도 동작한다. Story 1에서 `npm ls pdfjs-dist`와 Node에서 `getDocument` 1회 실행으로 확인한다. 막히면 이전 주 버전으로 고정하고 이유를 커밋 본문에 적는다 |
| Chromium이 만든 한국어 PDF에서 pdfjs가 글자를 못 꺼낸다(CID 글꼴·ToUnicode) | 예시 HTML은 `@fontsource/ibm-plex-sans-kr`의 woff2를 base64 `@font-face`로 넣어 매 생성 결과를 같게 한다. Node 로더에 `cMapUrl`(`pdfjs-dist/cmaps/`)·`cMapPacked: true`·`standardFontDataUrl`을 준다. Story 12에서 약 이름·숫자 포함 테스트로 바로 드러난다 |
| 실제 병원 서식마다 줄 묶기가 깨진다(spec Q-1) | 예시 서식 1종으로만 검증. 실제 서식을 받으면 픽스처를 더한다(spec 그대로) |
| Vercel이 `api/parse-text.ts`의 `../src/prescription/parseTextContract.ts`(`.ts` 확장자 import)를 번들링하지 못할 수 있다 | `parseTextContract.ts`는 `zod`만 import한다(상대 import 없음)로 제한해 위험을 줄인다. 배포 설정은 이 토픽 범위 밖이며, 배포 토픽에서 막히면 계약 파일을 `api/_lib/`로 옮기고 `src`가 그쪽을 import하도록 바꾼다 |
| 두 글자 이하 환자 이름이 든 줄을 못 지운다(spec Q-2) | spec 결정 그대로. 칸 이름 줄 규칙이 서식의 이름 칸을 지운다. 테스트에 두 글자 이름 사례를 넣어 동작을 고정한다 |

## Story List

### [x] Story 1: pdfjs-dist·@playwright/test 의존성 추가
- **Type**: config
- **Goal**: PDF 글자 추출(`pdfjs-dist`)과 예시 PDF 생성(`@playwright/test`)에 필요한 의존성 두 개만 `package.json`·`package-lock.json`에 더한다(공유 파일 충돌 지점 1·2).
- **Tasks**:
  - [x] T1.1 — Add pdfjs-dist to dependencies and @playwright/test to devDependencies
    - `npm install pdfjs-dist` / `npm install -D @playwright/test` (최신 안정 주 버전, `^` 범위)
    - 스크립트·다른 의존성은 바꾸지 않는다
  - [x] T1.2 — Verify pdfjs legacy build loads in Node
    - 스크래치 디렉터리에서 `node -e "import('pdfjs-dist/legacy/build/pdf.mjs').then(m=>console.log(typeof m.getDocument))"` → `function`
  - [x] T1.3 — Verify only package.json and package-lock.json changed
- **Completion Criteria**:
  - [x] `npm ls pdfjs-dist @playwright/test`가 두 패키지를 오류 없이 보여 준다
  - [x] T1.2 명령 출력이 `function`이다
  - [x] `git diff --name-only`가 `package.json`, `package-lock.json` 두 줄뿐이고, `package.json` diff는 의존성 두 줄 추가뿐이다
  - [x] `npm run typecheck`·`npm run lint`·`npm test`가 Story 전과 같이 통과한다(기존 테스트 보존)
- **Done**: 2d91e45e75a0abeb0b2a92bb81c3eaa5d59f4ad6
- **Commit**: `chore(deps): PDF 글자 추출과 예시 PDF 생성용 의존성 추가`
  ```
  pdfjs-dist(처방전 PDF 글자 추출)와 @playwright/test(예시 처방전 PDF 생성)를 더한다.
  Playwright는 기존 의존성에 없어 새로 추가한다.
  ```

### [x] Story 2: 단위 변환과 복용 시점 변환
- **Type**: tdd
- **Goal**: `src/prescription/units.ts`(단위 → foundation 단위 코드, S1)와 `src/prescription/timing.ts`(`whenToSlots`·`koreanUsageToSlots`·횟수별 기본 칸, G1·G2·G13)를 만든다(P2 일부).
- **Tasks**:
  - [x] T2.1 — Write table tests covering every row of the spec unit table
    - KR Core: `{tbl}`→TAB, `{cap}`→CAP, `mL`→ML, `mg`→비움, `g`→비움, `{packet}`→PACK, `{drop}`→비움, `code` 없고 `unit`만 있을 때 `unit`으로 판정, 알 수 없는 값→비움
    - 글자: 정·알→TAB, 캡슐·캅셀→CAP, ml·밀리리터→ML, 포→PACK, 방울→비움, 앞뒤 공백 허용
    - 출력 코드 전부가 `loadPhrases()`가 `ok`일 때 `data.languages.ko.units`의 키에 들어 있는지 확인하는 테스트
  - [x] T2.2 — Implement toUnitCode for FHIR quantities and Korean unit text
    - `unitCodeFromQuantity({code?, unit?})`, `unitCodeFromText(text)` → `string | undefined`
  - [x] T2.3 — Write table tests for every row of the original spec timing table
    - `MORN`·`ACM`·`CM`·`PCM` / `NOON`·`ACD`·`CD`·`PCD` / `EVE`·`ACV`·`CV`·`PCV` / `HS` 각각 칸·식사 조건
    - `AC`·`C`·`PC` 단독 → 기본 칸 모두에 식사 조건 + `slotsDefaulted: true`(횟수 1·2·3·4 기본 칸 확인)
    - `WAKE`·`NIGHT`·`PHS`, `timeOfDay` 있음, `when` 없음 → 기본 칸, 식사 조건 없음, `true`
    - `ACM`+`PCV` → 아침 식전·저녁 식후, `false`. `MORN`+`MORN` → 중복 유지. `MORN`+`PC` → 기본 칸(G1)
    - 횟수 없음·0·5 → `slots: []`, `false`(G2)
  - [x] T2.4 — Implement whenToSlots and defaultSlots
  - [x] T2.5 — Write table tests for koreanUsageToSlots
    - «아침 저녁 식후»→아침·저녁 식후, «아침 식전, 저녁 식후»→칸별 다름, «취침 전»·«취침전»→bedtime(식사 조건 없음), «매 식후» 횟수 3 → 기본 3칸 식후 `true`, «식사와 함께» → WITH_MEAL, 낱말 없음 → 기본 칸 `true`, «아침 공복» → 아침, 식사 조건 없음(S4)
    - 출력 식사 코드가 `data.languages.ko.meals` 키에 들어 있는지 확인
  - [x] T2.6 — Implement koreanUsageToSlots
  - [x] T2.7 — Add an immutability test that freezes inputs before calling each function
- **Completion Criteria**:
  - [x] `npx vitest run src/prescription/units.test.ts src/prescription/timing.test.ts` 통과
  - [x] spec §3.2 단위 표 8행과 원본 스펙 §3.4 복용 시점 표 6행이 각각 표 테스트 행으로 있다(행마다 1건 이상)
  - [x] 출력 단위·식사 코드가 ko 언어 파일 `units`·`meals` 키의 부분집합임을 확인하는 테스트가 통과한다
  - [x] 동결한 입력으로 호출해도 예외가 없고 입력이 바뀌지 않는 테스트가 통과한다
  - [x] `src/prescription/*.ts`가 `src/phrases/schema`를 import하지 않는다(`grep -rn "phrases/schema" src/prescription` 0건)
  - [x] `git diff --name-only`가 `src/prescription/` 아래 경로뿐이다
  - [x] `npm run lint`·`npm run typecheck`·`npm test`(커버리지 80% 이상) 통과
- **Done**: ade21d05e34225eb3a342ccd1485d007280d9820
- **Commit**: `feat(prescription): 단위와 복용 시점 변환 추가`

### [x] Story 3: 자유 용법(Y6) 판정과 freeText 만들기
- **Type**: tdd
- **Goal**: `src/prescription/irregular.ts`에 KR Core 용법과 한국어 용법 글자의 자유 용법 판정, `freeText` 출처 선택·자동 생성(G4·G7)을 만든다(P2 나머지).
- **Tasks**:
  - [x] T3.1 — Write table tests for irregular detection from FHIR dosage
    - `doseRange` → true, `periodUnit: "wk"` → true, `period: 2`+`d` → true, `asNeededBoolean: true`·`asNeededCodeableConcept` → true, `period: 1`+`d`·`period` 없음+`d` → false, `periodUnit` 없음 → false(G4)
  - [x] T3.2 — Write table tests for irregular detection from Korean text
    - 용량 «1~2»·«1-2», «격일»·«주 2회»·«3일마다», «필요시»·«prn»·«PRN»·«통증 시»·«열날 때» → true / «1일 3회 식후» → false
  - [x] T3.3 — Write tests for freeText source and generated sentences
    - 원문 있음 → 원문 그대로(공백 포함 변형 없음)
    - 원문 없음: `doseRange` 1~2 `{tbl}` → «1회 1~2정», 단위 매핑 실패 시 입력 단위 글자, `period 1 wk frequency 2` → «1주마다 2회», `period 2 d` → «2일마다 …회», `mo` → «개월»
    - 값 부족(`high` 없음, 단위 글자 없음, `periodUnit: "h"`, 필요시만) → `undefined`
  - [x] T3.4 — Implement isIrregularDosage, isIrregularText and buildFreeText
- **Completion Criteria**:
  - [x] `npx vitest run src/prescription/irregular.test.ts` 통과
  - [x] spec §3.2 "자유 용법" 세 조건(범위·주기·필요시)마다 FHIR 사례와 글자 사례가 각각 1건 이상 있다
  - [x] 자동 문장 두 틀(«1회 {low}~{high}{단위}», «{period}{일·주·개월}마다 {frequency}회»)과 "만들 수 없으면 비움" 사례가 테스트에 있다
  - [x] 동결한 입력으로 호출해도 입력이 바뀌지 않는 테스트가 통과한다
  - [x] `git diff --name-only`가 `src/prescription/` 아래 경로뿐이다
  - [x] `npm run lint`·`npm run typecheck`·`npm test` 통과
- **Done**: 832bf5dfdb84f63efec6a11869db0a37a698a5eb
- **Commit**: `feat(prescription): 자유 용법 판정과 용법 문장 만들기 추가`

### [x] Story 4: KR Core 파서 parseKrCore
- **Type**: tdd
- **Goal**: `src/prescription/krcore.ts`에 `parseKrCore(json: unknown)`을 만들어 KR Core JSON을 AI 없이 `Medication[]`로 바꾼다(P1 동작, G5·G8~G11).
- **Tasks**:
  - [x] T4.1 — Write tests for input contract and whole-file rejection
    - JSON 아닌 문자열·숫자·`null` → `notJson`, `Patient` 단독·빈 `Bundle` → `noMedicationRequest`, 문자열 JSON 입력도 받음
  - [x] T4.2 — Write tests for medication reference resolution and product name order
    - `#id` → `contained`, `Medication/<id>` → Bundle 항목 `resourceType/id`, 절대 URL → `entry.fullUrl`, 파일 밖 참조 → `productName: ""` 행 유지
    - 이름 순서 4단계와 EDI 코드만 → `"EDI <코드>"`
  - [x] T4.3 — Write tests for ingredient lookup locations and ATC rules
    - `medicationCodeableConcept.extension` 우선 → `MedicationRequest.extension` → `Medication.ingredient`
    - ATC 1개·사전에 있음 → `ingredientCode`, SNOMED만·`data-absent-reason`·사전에 없음·성분 2개 이상 → 없음
    - 사전에 있는 제품명이지만 ATC가 다른 경우 `ingredientCode`를 넣지 않음(G10)
  - [x] T4.4 — Write tests for dosage mapping and partial failures
    - 1회량·단위·횟수·칸·일수·`irregular`·`freeText`·`slotsDefaulted` 매핑, `confirmed: false`, `manualFields: []`, `source: "krcore"`
    - `dosageInstruction` 타입 오류 항목 → `errors: [{index, reason: "invalidStructure"}]`, 나머지 행은 `meds`에 남음
    - 결과·행 `sourceText` 규칙(G11), `Patient` 이름이 결과 어디에도 없음
    - 동결한 입력 불변 테스트
  - [x] T4.5 — Implement parseKrCore with lenient Zod resource schemas
    - FHIR 리소스는 필요한 필드만 느슨한 Zod 스키마(`passthrough`)로 읽고, 결과 행마다 `MedicationSchema.safeParse` 후 실패면 `invalidMedication`
    - 성분 확인은 `src/phrases/index.ts`의 `lookupIngredient`만 사용
- **Completion Criteria**:
  - [x] `npx vitest run src/prescription/krcore.test.ts` 통과
  - [x] T4.1~T4.4의 사례(전체 거절 2종, 참조 3종, 이름 순서, 성분 위치 3곳·ATC 규칙 5종, 부분 실패, 불변)가 각각 테스트로 있다
  - [x] `src/prescription/krcore.ts`에 `fetch`·`openai` 사용이 없다(`grep -nE "fetch|openai" src/prescription/krcore.ts` 0건, AI·네트워크 없음)
  - [x] 돌려주는 모든 행이 `MedicationSchema.parse`를 통과한다는 단언이 테스트에 있다
  - [x] `git diff --name-only`가 `src/prescription/` 아래 경로뿐이다
  - [x] `npm run lint`·`npm run typecheck`·`npm test` 통과
- **Done**: 0d35b20785f6833f0b5e31bf57373fb63faf5746
- **Commit**: `feat(prescription): KR Core 처방 파일 파서 추가`

### [x] Story 5: KR Core 예시 파일 3종과 기대 약 표
- **Type**: tdd
- **Goal**: `fixtures/krcore/`에 spec §3.5의 예시 3종과 `*.expected.json`을 만들고, `parseKrCore` 결과가 기대 약 표와 필드 단위로 같음을 테스트로 고정한다(P1 검증 기준).
- **Tasks**:
  - [x] T5.1 — Write bundle-reference.json and its expected file
    - `Bundle`, `#id` contained 1건 + Bundle 항목 참조 1건, `when: ["ACM","PCV"]`, `HS`. 약은 foundation 예시 세트·성분명 사전에 있는 제품(예: 리리카캡슐75밀리그램 N03AX16, 넥시움정20밀리그램 A02BC05)
  - [x] T5.2 — Write single-codeable.json and its expected file
    - 단일 `MedicationRequest`, 공식 예시 02 형식(성분 확장이 `medicationCodeableConcept` 안), `frequency: 3`·`when: ["PC"]` → 기본 3칸 식후 `slotsDefaulted: true` (예: 리피토정10밀리그램 C10AA05)
  - [x] T5.3 — Write missing-values.json and its expected file
    - 1회량 없음, 일수 없음, EDI 코드만, 복합제(성분 확장 2개 이상), `doseRange`(원문 없음 → «1회 1~2정»), `periodUnit: "wk"`(원문 있음 → 원문), 형식이 깨진 항목 1개 → `errors`
  - [x] T5.4 — Add fixtures/krcore/krcore.test.ts comparing parser output to expected files
    - 기대 파일 형식 `{ meds: Medication[](sourceText 제외), errors: {index, reason}[] }`
    - 비교 필드: `productName`·`ingredientCode`·`dose`·`unitCode`·`frequency`·`slots`·`days`·`irregular`·`freeText`·`slotsDefaulted`(+`confirmed`·`manualFields`·`source`)
    - 기대 파일 자체가 `MedicationSchema`를 통과하는지 확인
  - [x] T5.5 — Fix parser gaps found by the fixture test
- **Completion Criteria**:
  - [x] `npx vitest run fixtures/krcore` 통과, 3개 파일 모두 기대 약 표와 같다
  - [x] `missing-values.expected.json`에서 1회량 없는 행은 `dose`가, 일수 없는 행은 `days`가 없고, 복합제·EDI 행은 `ingredientCode`가 없으며, `errors` 길이가 1이다
  - [x] 예시 파일에 실명·주민번호·`Patient` 이름 값이 없다(가상 값만; `grep -rnE "[0-9]{6}-[1-8]" fixtures/krcore` 0건)
  - [x] `git diff --name-only`가 `fixtures/krcore/`·`src/prescription/` 아래 경로뿐이다(`fixtures/examples/**`는 바뀌지 않음)
  - [x] `npm run lint`(JSON 형식 포함)·`npm run typecheck`·`npm test` 통과
- **Done**: 9544525c1ac8062d0bcd7cf116f8275138c71191
- **Commit**: `test(fixtures): KR Core 예시 처방 파일 3종과 기대 약 표 추가`

### [x] Story 6: 개인정보 줄 제거 redact
- **Type**: tdd
- **Goal**: `src/prescription/redact.ts`에 `redact(text, patientName?)`을 만들어 주민번호 형식·칸 이름·환자 이름이 든 줄을 줄 단위로 지운다(P4 앞부분, spec §3.3 3단계).
- **Tasks**:
  - [x] T6.1 — Write table tests for resident number patterns
    - `800101-1234567`, `800101 - 1234567`, `800101-1******`, `800101-*******` → 줄 삭제 / 약 줄의 숫자(«1정 3회 5일», EDI 9자리) → 유지
  - [x] T6.2 — Write table tests for field labels and patient names
    - «성명»·«환자명»·«환자 성명»·«수진자»·«주민등록번호» 줄 삭제
    - 세 글자 이름(공백 섞인 «홍 길동» 포함)이 든 줄 삭제, 두 글자 이름은 단독 비교하지 않음(칸 이름 줄로만 삭제, spec Q-2), `patientName` 없음·빈 문자열 → 이름 규칙 없음
    - 약 줄은 남고 `removedCount`가 지운 줄 수와 같다, 줄 순서 유지, `\r\n` 입력 처리
  - [x] T6.3 — Implement redact returning a new text and removedCount
- **Completion Criteria**:
  - [x] `npx vitest run src/prescription/redact.test.ts` 통과
  - [x] spec §3.3 3단계 세 규칙과 두 글자 이름 예외가 각각 표 테스트 행으로 있다
  - [x] 모든 사례에서 약 줄이 결과에 남는다는 단언이 있다
  - [x] `git diff --name-only`가 `src/prescription/` 아래 경로뿐이다
  - [x] `npm run lint`·`npm run typecheck`·`npm test` 통과
- **Done**: 2e13c8c54a3a222b2a54c96825f3a694bba7a327
- **Commit**: `feat(prescription): 처방 글자의 개인정보 줄 제거 추가`

### [x] Story 7: /api/parse-text 계약과 응답 행 → 약 표 변환
- **Type**: tdd
- **Goal**: 클라이언트·서버가 같이 쓰는 `src/prescription/parseTextContract.ts`(요청·응답 Zod 스키마, 10,000자 상한, S3)와 `src/prescription/fromTextRow.ts`(응답 행 → `Medication`, G12)를 만든다.
- **Tasks**:
  - [x] T7.1 — Write tests for request validation limits
    - 1자·10,000자 통과, 10,001자·빈 문자열·공백만 → 거절(코드 포인트 기준), `text`가 문자열이 아님 → 거절
  - [x] T7.2 — Write tests for the response row schema
    - spec §3.4 스키마(`line` 1 이상 정수, `productName` 필수, 나머지 선택 문자열), `rows` 누락·타입 오류 거절
  - [x] T7.3 — Implement parseTextContract.ts importing only zod
  - [x] T7.4 — Write table tests for row to Medication conversion
    - 용량 «1»·«0.5»·«1정»(단위 글자 추출)·«1~2»(irregular), 횟수 «3»·«1일 3회»·«TID»·«bid»·«하루 세 번»(비움), 일수 «5»·«5일», 용법 «아침 식전»·«필요시» → `slots: []`·`irregular`·`freeText` = 용법 원문
    - 모든 행 `source`는 인자값(`"pdf"`/`"text"`), `sourceText` = 넘긴 전체 텍스트, `ingredientCode` 없음, `confirmed: false`, `manualFields: []`, `MedicationSchema` 통과
  - [x] T7.5 — Implement rowToMedication using units, timing and irregular modules
- **Completion Criteria**:
  - [x] `npx vitest run src/prescription/parseTextContract.test.ts src/prescription/fromTextRow.test.ts` 통과
  - [x] `parseTextContract.ts`의 import가 `zod` 하나뿐이다(`grep -n "^import" src/prescription/parseTextContract.ts` 결과가 zod 한 줄)
  - [x] spec §3.2 횟수 규칙(숫자·QD~QID·«1일 n회») 사례가 모두 테스트에 있다
  - [x] `git diff --name-only`가 `src/prescription/` 아래 경로뿐이다
  - [x] `npm run lint`·`npm run typecheck`·`npm test` 통과
- **Done**: d4223e23dad23229a697fe60cd79c0a3d08a6305
- **Commit**: `feat(prescription): 처방 글자 해석 요청 계약과 응답 행 변환 추가`

### [x] Story 8: /api/parse-text 서버리스 함수
- **Type**: tdd
- **Goal**: `api/parse-text.ts`에 입력 검증·OpenAI 호출·형식 오류 1회 재요청·일반 오류 응답을 만들고, `api/`를 타입 검사·테스트·커버리지 게이트에 연결한다(P5 서버 부분, G14, 공유 파일 충돌 지점 3·4).
- **Tasks**:
  - [x] T8.1 — Register api in root tsconfig references and vitest node project
    - 루트 `tsconfig.json` `references`에 `./api/tsconfig.json`, `api/tsconfig.json`에 `tsBuildInfoFile: "../node_modules/.tmp/tsconfig.api.tsbuildinfo"`
    - `vitest.config.ts` `node` 프로젝트 `include`에 `'api/**/*.test.ts'`, `coverage.include`에 `'api/**/*.ts'`
  - [x] T8.2 — Write handler tests for input validation and env configuration
    - 빈 입력·10,001자·JSON 아님 → 400과 일반 문구, `OPENAI_API_KEY` 또는 `OPENAI_MODEL` 없음 → 500(응답 본문에 변수 이름·값 없음)
  - [x] T8.3 — Write handler tests for OpenAI call and retry policy
    - 주입한 `fetchImpl`로 요청 확인: `Authorization: Bearer <키>`, 모델 = `OPENAI_MODEL`, `response_format` json, 줄 번호 붙인 원문, 시스템 프롬프트에 "원문 글자를 그대로 옮기고 해석·계산하지 않는다" 지시
    - 정상 → 200 `{ rows }`, 첫 응답 형식 오류 → 2번째 호출 성공 시 200(호출 2회), 두 번 모두 오류 → 502(호출 2회), OpenAI 500·네트워크 예외 → 502(호출 1회)
    - 모든 사례에서 `console.log/info/warn/error`가 요청 본문 글자를 담아 호출되지 않음(spy)
  - [x] T8.4 — Implement createParseTextHandler and export POST
    - 키는 `process.env`에서만 읽고 코드·테스트에 실제 키를 두지 않는다
- **Completion Criteria**:
  - [x] `npx vitest run --project node api/` 통과
  - [x] 재요청 정책 4가지(정상·1회 후 성공·2회 실패·업스트림 실패)의 호출 횟수 단언이 있다
  - [x] 오류 응답 본문이 일반 문구뿐이고 요청 원문·키가 들어 있지 않다는 단언이 있다
  - [x] 요청 본문을 로그로 남기지 않는다는 spy 단언이 있다
  - [x] `grep -rnE "sk-[A-Za-z0-9]" api src/prescription` 0건(하드코딩 키 없음)
  - [x] `npm run typecheck`가 `api/`를 검사한다(일부러 `api/parse-text.ts`에 타입 오류를 넣으면 실패함을 1회 확인 후 되돌림)
  - [x] `git diff --name-only`가 `api/`, `tsconfig.json`, `vitest.config.ts` 경로뿐이고, `tsconfig.json`·`vitest.config.ts` diff가 T8.1의 항목 추가뿐이다
  - [x] `npm run lint`·`npm test`(커버리지 80% 이상, `api/` 포함) 통과
- **Done**: 067d41cd2641b62b980dc629f583dc2de72c2076
- **Commit**: `feat(api): 처방 글자를 약 표 행으로 옮기는 parse-text 함수 추가`
  ```
  입력 1~10,000자 검증, 형식이 틀린 AI 응답은 1번 다시 요청하고 또 틀리면 502.
  api/를 루트 타입 검사와 테스트·커버리지 대상에 연결한다.
  ```

### [x] Story 9: 텍스트 경로 클라이언트 parsePrescriptionText
- **Type**: tdd
- **Goal**: `src/prescription/fromText.ts`에 `parsePrescriptionText(text, source, patientName?)`(redact → `/api/parse-text` → 행 변환, G15)를 만들고, 요청 본문에 환자 이름·번호가 없음을 fetch mock으로 확인한다(P4 뒷부분·P5 클라이언트 부분).
- **Tasks**:
  - [x] T9.1 — Write tests for request body redaction with a fetch mock
    - 이름·주민번호·칸 이름 줄이 든 처방 글자 → `vi.stubGlobal('fetch', …)`로 받은 본문 `{ text }`에 이름·번호가 없고 약 줄은 있음, 요청 대상 `/api/parse-text`·`POST`·JSON
  - [x] T9.2 — Write tests for status mapping and success result
    - 200 → `{ ok: true, meds, sourceText, removedCount }`(모든 행 `sourceText` = 지운 뒤 전체 텍스트), 400 → `badRequest`, 502 → `aiFailed`, 500 → `aiFailed`, 200인데 스키마 밖 → `aiFailed`, fetch 예외 → `network`
    - `source: "text"`·`"pdf"`가 행에 그대로 들어감, 입력 문자열 불변
  - [x] T9.3 — Implement parsePrescriptionText using redact, contract schema and rowToMedication
- **Completion Criteria**:
  - [x] `npx vitest run src/prescription/fromText.test.ts` 통과
  - [x] 요청 본문에 예시 환자 이름·번호 문자열이 없다는 단언이 있다(spec P4)
  - [x] spec §3.1 반환 유니온의 세 오류(`badRequest`·`aiFailed`·`network`)가 각각 테스트로 있다
  - [x] `git diff --name-only`가 `src/prescription/` 아래 경로뿐이다
  - [x] `npm run lint`·`npm run typecheck`·`npm test` 통과
- **Done**: 14687486f5819ef53112641c4540fb2c41a3b1c5
- **Commit**: `feat(prescription): 처방 글자에서 약 표를 만드는 클라이언트 추가`

### [x] Story 10: PDF 글자 추출 extractPdfText
- **Type**: tdd
- **Goal**: `src/prescription/pdf.ts`에 파일 형식 확인, `pdfjs-dist` 글자 조각의 줄 묶기, 스캔 PDF 판정을 만든다(P3 동작, G16·G17).
- **Tasks**:
  - [x] T10.1 — Write tests for file type checks
    - `type`이 `image/png`인 파일, `text/plain` 파일, `type`은 `application/pdf`인데 `%PDF-` 머리가 없는 파일 → `notTextPdf`(로더를 부르지 않음)
  - [x] T10.2 — Write table tests for groupTextItems
    - y 차이 2pt 이내 → 한 줄(경계 2.0 포함, 2.1 분리), 줄 안 x 오름차순, 줄은 위에서 아래, 빈 조각 무시, 여러 쪽 `\n` 연결
  - [x] T10.3 — Write tests for scan threshold and unreadable documents with a fake loader
    - 2쪽 문서 공백 아닌 글자 39자 → `notTextPdf`, 40자 → `ok`(`pageCount: 2`), 로더 예외·`getTextContent` 예외 → `unreadable`
  - [x] T10.4 — Implement extractPdfText with an injectable loader and default pdfjs loader
    - 테스트 파일 첫 줄 `// @vitest-environment node`
    - 기본 로더는 동적 import + `?url` 워커 지정
- **Completion Criteria**:
  - [x] `npx vitest run src/prescription/pdf.test.ts` 통과
  - [x] 스캔 판정 경계(쪽 수 × 20 미만 거절, 같으면 통과)와 y 허용 오차 경계(2pt) 사례가 테스트에 있다
  - [x] 이미지 파일·PDF가 아닌 파일이 `{ ok: false, reason: "notTextPdf" }`라는 단언이 있다
  - [x] `git diff --name-only`가 `src/prescription/` 아래 경로뿐이다(`vitest.config.ts` 변경 없음)
  - [x] `npm run lint`·`npm run typecheck`·`npm test`(커버리지 80% 이상) 통과
- **Done**: 505409afcf7394bb372c4589fb3e0147cd4f084b
- **Commit**: `feat(prescription): 처방전 PDF 글자 추출과 스캔 PDF 거절 추가`

### [x] Story 11: 예시 처방전 PDF 생성 스크립트와 PDF 2종
- **Type**: infra
- **Goal**: `scripts/make-prescription-fixtures.ts`(Playwright `page.pdf()`)로 법정 서식 모양 `fixtures/prescriptions/sample.pdf`와 글자 레이어 없는 `scanned.pdf`를 만들어 커밋한다(spec §3.5).
- **Tasks**:
  - [x] T11.1 — Write the generator script rendering a form-9 style HTML to PDF
    - 가상 환자 이름(세 글자, 예 «김가명»)·`******`로 가린 번호(예 `900101-1******`), 서식 칸 이름(«성명»·«주민등록번호»·«처방 의약품의 명칭»·«1회 투약량»·«1일 투여횟수»·«총 투약일수»·«용법»)
    - 약 4행: 예시 세트 제품, 식후·식전 혼합, 필요시 1행(용법 «통증 시 필요시»), «공복»·«자기 전»은 쓰지 않음(S4)
    - 글꼴은 `@fontsource/ibm-plex-sans-kr` woff2를 base64 `@font-face`로 넣음
  - [x] T11.2 — Render scanned.pdf from a screenshot-only HTML page
    - 같은 화면을 `page.screenshot()` → `<img>` 하나만 있는 HTML → `page.pdf()`
  - [x] T11.3 — Run the script and commit both PDFs
    - `npx playwright install chromium` 후 `node scripts/make-prescription-fixtures.ts`
- **Completion Criteria**:
  - [x] `node scripts/make-prescription-fixtures.ts`가 exit 0으로 끝나고 `fixtures/prescriptions/sample.pdf`·`scanned.pdf`가 생기며 둘 다 `%PDF-`로 시작한다(`head -c 5`)
  - [x] 스크립트·HTML에 실명·실제 주민번호가 없다(번호는 뒤 7자리 중 6자리가 `*`)
  - [x] `git diff --name-only`가 `scripts/make-prescription-fixtures.ts`, `fixtures/prescriptions/sample.pdf`, `fixtures/prescriptions/scanned.pdf`뿐이다
  - [x] `npm run lint`·`npm run typecheck`(`tsconfig.node.json`이 `scripts/**` 검사)·`npm test` 통과
- **Done**: 97f40745d7e5250566bdb9ae4b87c9a130c16ee7
- **Commit**: `chore(fixtures): 예시 처방전 PDF와 생성 스크립트 추가`

### [x] Story 12: 예시 처방전으로 PDF → 약 표 전 과정 검증
- **Type**: tdd
- **Goal**: `fixtures/prescriptions/`에 `sample.expected.json`·`parse-text.mock.json`과 테스트를 더해 P3(추출·거절), P4(요청 본문 개인정보 없음), P5(mock OpenAI 응답 → 기대 약 표)를 실제 예시 파일로 고정한다.
- **Tasks**:
  - [x] T12.0 — Join narrow-gap text items without a space in groupTextItems (G18)
    - fontsource 한글 글꼴은 범위별 조각 글꼴이라 한 단어가 여러 조각으로 나온다. `src/prescription/pdf.ts`의 `groupTextItems`를 G16 갱신 규칙대로 고치고, `pdf.test.ts`에 간격 경계 사례(좁은 간격 → 붙임, 넓은 간격 → 공백, `width` 없음 → 공백)를 더한다
  - [x] T12.1 — Write tests that extract sample.pdf and reject scanned.pdf in Node
    - 테스트 파일 첫 줄 `// @vitest-environment node`, 로더는 `pdfjs-dist/legacy/build/pdf.mjs`(+`cMapUrl`·`standardFontDataUrl`)
    - `sample.pdf` 텍스트에 약 4행의 제품명과 1회량·횟수·일수 숫자가 모두 들어 있음, `scanned.pdf` → `notTextPdf`
  - [x] T12.2 — Write parse-text.mock.json as an OpenAI chat completion body
    - `choices[0].message.content`가 spec §3.4 `rows` JSON(원문 글자 그대로, 줄 번호는 지운 뒤 텍스트 기준)
  - [x] T12.3 — Write sample.expected.json for the four rows
    - 필요시 행은 `irregular: true`·`slots: []`·`freeText` = 용법 원문, 나머지는 칸별 식사 조건
  - [x] T12.4 — Add the end-to-end test from PDF to medication table
    - `extractPdfText(sample.pdf)` → `parsePrescriptionText(text, "pdf", "김가명")`, 전역 `fetch` mock이 요청을 `createParseTextHandler({ fetchImpl: OpenAI mock(parse-text.mock.json), env: 테스트 값 })`로 넘김
    - 결과 `meds`(sourceText 제외)가 `sample.expected.json`과 같음, 모든 행 `sourceText` = 결과 `sourceText`
    - `/api/parse-text` 요청 본문과 OpenAI로 가는 본문에 환자 이름·번호 문자열이 없음, `removedCount ≥ 2`
- **Completion Criteria**:
  - [x] `npx vitest run fixtures/prescriptions` 통과
  - [x] `sample.pdf` 텍스트에 기대 약 표의 제품명 4개와 숫자가 모두 들어 있다는 단언이 있다(spec P3)
  - [x] `sample.pdf` 텍스트에서 제품명이 조각 사이 공백 없이 그대로 나온다(G18)
  - [x] `scanned.pdf` 거절 단언이 있다(spec P3)
  - [x] 두 요청 본문에 예시 환자 이름·번호가 없다는 단언이 있다(spec P4)
  - [x] PDF → 약 표 결과가 `sample.expected.json`과 같다(spec P5)
  - [x] `git diff --name-only`가 `fixtures/prescriptions/`·`src/prescription/` 아래 경로뿐이다(`fixtures/examples/**`·`src/check/**` 변경 없음)
  - [x] `npm run lint`·`npm run typecheck`·`npm test`(커버리지 80% 이상) 통과
- **Done**: 064cecb596240108c5e473357a68912e6540641d
- **Commit**: `test(fixtures): 예시 처방전 PDF에서 약 표까지 검증 추가`
