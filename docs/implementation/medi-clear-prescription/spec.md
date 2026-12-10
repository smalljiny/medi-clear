# medi-clear-prescription Spec

**Status**: Draft
**Date**: 2026-12-09
**Author**: @smalljiny

> **Scope**: PRD FR-03(KR Core 파일)·FR-04(처방전 PDF·텍스트) 처방 입력. 세 가지 입력을 foundation의 `Medication[]` 약 표로 만드는 `src/prescription/`과 `api/parse-text.ts`, 예시 파일을 만든다. 원본 스펙 `docs/_local/backlog-split/medi-clear/spec.md`(이하 "원본 스펙") §3.1·§3.4를 구체화하고, 도메인 계약은 foundation 스펙 `docs/_local/backlog/medi-clear-foundation/spec.md` §3.2를 따른다. GitHub 이슈 #3.

## 1. Overview

### 1.1 Background
의료진은 처방을 다시 입력하지 않고 원문에서 약 표를 만든다(PRD FR-03·04). KR Core 파일은 구조화된 FHIR R4 JSON이라 AI 없이 읽는다. 처방전 PDF는 전산에서 저장한 글자 있는 PDF만 받고, 글자를 꺼내 개인정보 줄을 지운 뒤 AI가 표로 옮긴다. 공식 KR Core 예시 4개를 확인한 결과, 성분 확장은 `medicationCodeableConcept` 안에 있고 복합제·SNOMED·unknown 성분 코드가 있다(리서치 보고서).

### 1.2 Purpose
- `parseKrCore`: KR Core JSON → 약 표(AI 없음)
- `extractPdfText`·`redact`·`parsePrescriptionText`: 처방전 PDF·붙여 넣은 텍스트 → 약 표
- 세 경로가 같이 쓰는 단위·복용 시점·자유 용법(Y6) 변환
- 검증용 예시 파일(KR Core 3종, 처방전 PDF 2종)

### 1.3 Coupling Rationale
세 입력은 결과가 같은 `Medication[]`이고, 단위·복용 시점·자유 용법 변환 코드를 함께 쓴다. 변환만 먼저 병합하면 쓰는 곳이 없고, 입력 경로별로 나누면 변환 규칙이 두 PR에 걸쳐 바뀐다.

## 2. Goals

| ID | 목표 | 검증 기준 |
|----|------|-----------|
| P1 | KR Core 파서 (FR-03) | 예시 파일 3종(§3.5)이 기대 약 표(`*.expected.json`)와 필드 단위로 같다(약 이름·1회량·단위·횟수·칸·일수·`irregular`·`freeText`·`slotsDefaulted`). 값이 빠진 행은 그 필드가 비어 있다(노랑 판정은 검사 엔진). JSON이 아니거나 `MedicationRequest`가 0개면 `{ ok: false, reason }`으로 거절한다. 일부 항목만 실패하면 읽은 행과 실패 목록(항목 인덱스·이유)을 함께 돌려준다 |
| P2 | 복용 시점·단위·자유 용법 변환 | 원본 스펙 §3.4 복용 시점 변환표의 모든 행과 §3.2 단위 표의 모든 행을 표 형식 단위 테스트로 확인한다. 기본 칸을 쓰면 `slotsDefaulted: true`. `doseRange`·하루 단위가 아닌 주기·필요시는 `irregular: true`와 §3.2 규칙의 `freeText` |
| P3 | PDF 글자 추출·거절 (FR-04) | `sample.pdf`에서 꺼낸 텍스트에 예시 처방 약 이름·숫자가 모두 들어 있다. `scanned.pdf`, 이미지 파일, PDF가 아닌 파일은 `{ ok: false, reason: "notTextPdf" }`로 거절한다(화면 문구 "전산에서 PDF로 저장해 주세요"는 #5) |
| P4 | 개인정보 줄 제거 (FR-04) | `redact` 표 형식 테스트: 주민번호 형식(마스킹 포함), 칸 이름(«성명»·«환자명»·«수진자»·«주민등록번호»), 입력한 환자 이름이 든 줄이 지워지고 약 줄은 남는다. `/api/parse-text` 요청 본문에 예시 환자 이름·번호가 없음을 fetch mock으로 확인한다 |
| P5 | `/api/parse-text` | mock OpenAI 응답으로 `sample.pdf` 텍스트 → 약 표가 기대 약 표와 일치한다. 형식이 틀린 응답이면 1번 다시 요청하고, 또 틀리면 오류를 돌려준다. 입력 10,000자 초과·빈 입력은 400 |

## 3. Architecture

### 3.1 모듈

| 파일 | 역할 |
|------|------|
| `src/prescription/krcore.ts` | `parseKrCore(json: unknown): { ok: true, meds, errors, sourceText } \| { ok: false, reason }`. 원본 스펙 §3.4 매핑표·입력 파일 계약을 따른다. `sourceText`는 각 `dosageInstruction.text`를 줄로 이은 것 |
| `src/prescription/timing.ts` | `whenToSlots(when[], frequency)`(원본 §3.4 표), `koreanUsageToSlots(text, frequency)`(PDF 경로: «아침»·«점심»·«저녁»·«취침 전», «식전»·«식후»·«식사와 함께», «매 식후»는 끼니 지정 없음). 칸을 정하지 못하면 횟수별 기본 칸 + `slotsDefaulted: true` |
| `src/prescription/units.ts` | §3.2 단위 표 |
| `src/prescription/irregular.ts` | §3.2 자유 용법 판정과 `freeText` 만들기 |
| `src/prescription/pdf.ts` | `extractPdfText(file: File): Promise<{ ok: true, text, pageCount } \| { ok: false, reason: "notTextPdf" \| "unreadable" }>`. `pdfjs-dist`로 쪽마다 `getTextContent()` 조각을 y좌표(`transform[5]`, 허용 오차 2pt)로 묶어 x 순서로 이은 줄을 만든다. 줄 안 조각은 앞 조각 끝과의 간격이 글자 높이의 0.15배 미만이면 공백 없이, 그 밖이면 공백으로 잇는다(조각 글꼴 대응). 파일 20MB·50쪽 상한(크기 초과는 `unreadable`). 배포 로더는 `pdfjs-dist`의 cMap·표준 글꼴을 `BASE_URL` + `pdfjs/` 아래에서 읽는다(Vite 플러그인이 빌드 결과에 복사하고 개발 서버에서 내준다), `isEvalSupported`·`enableXfa`는 끈다 |
| `src/prescription/redact.ts` | `redact(text, patientName?): { text, removedCount }` (§3.3) |
| `src/prescription/fromText.ts` | `parsePrescriptionText(text, source: "pdf" \| "text", patientName?)`: `redact` → `/api/parse-text` → 응답 행을 `Medication`으로 변환. 반환은 `{ ok: true, meds, sourceText, removedCount } \| { ok: false, reason: "badRequest" \| "aiFailed" \| "network" }`(400·403·413 → `badRequest`, 그 밖 2xx 아님·응답 형식 오류 → `aiFailed`, fetch 실패 → `network`. 개인정보 줄을 지운 뒤 비었거나 10,000자를 넘으면 요청하지 않고 `badRequest`). #4가 공통 클라이언트에 연결하면서 `rateLimited`·`timeout`을 더한다(pipeline §3.5). 모든 행의 `Medication.sourceText`는 지운 뒤 **전체** 텍스트다(R4가 원문 전체로 대조) |
| `api/parse-text.ts` | §3.4 |

모든 함수는 입력을 바꾸지 않는다. 결과 `Medication`은 foundation Zod 스키마로 검증한 뒤 돌려준다. `confirmed`는 `false`, `manualFields`는 빈 배열이다.

### 3.2 변환 규칙

**성분** — 성분 코드는 `medicationCodeableConcept.extension`(공식 예시 02~04의 위치) → `MedicationRequest.extension` → 참조한 `Medication.ingredient[].itemCodeableConcept` 순서로 찾는다. ATC(`http://www.whocc.no/atc`) 코딩만 사전 조회에 쓴다.
- ATC 성분이 정확히 1개이고 성분명 사전에 있으면 `ingredientCode`를 넣는다.
- ATC가 없음(SNOMED만, `data-absent-reason`), 사전에 없음, **성분 2개 이상(복합제)** → `ingredientCode` 없이 제품명만 둔다. 검사 엔진이 노랑 Y4로 판정한다(복합제는 변경표 A-14).

**단위** (`doseQuantity.code`·`unit` 또는 PDF 글자 → `unitCode`)

| 입력 | `unitCode` |
|------|------------|
| `{tbl}`, 정, 알 | `TAB` |
| `{cap}`, 캡슐, 캅셀 | `CAP` |
| `mL`, ml, 밀리리터 | `ML` |
| `mg` | 비움 |
| `g` | 비움 |
| 포, `{packet}` | `PACK` |
| 방울, `{drop}` | 비움 |
| 그 밖 | 비움(검사 엔진 Y1) |

`unitCode`는 foundation 언어 파일 `units` 키의 부분집합이다(`mg`·`g`·방울은 언어 파일에 단위 코드가 없어 비운다, 계획 S1). foundation F3 ③(언어 간 키 일치)가 목록을 고정한다.

**용량** — PDF 글자는 숫자가 정확히 하나이고 앞뒤에 분수·범위 기호가 없을 때만 `dose`로 읽는다(«1/2정»·«1회 2정»은 비움, 검사 엔진 Y1). 안전 정수·유한 수가 아니면 비운다.

**횟수** — KR Core는 `frequency`(`period=1`·`periodUnit=d`). PDF 글자는 숫자, «QD·BID·TID·QID»(→ 1~4, PRD FR-03), «1일(에) n회»·«하루 n회»·«n회»를 글자 전체가 그 형태일 때만 읽는다. 빈칸 표시·0·안전 정수 밖 값은 `frequency`만 비운다. 그 밖의 횟수 글자(«주 n회»·«월 1회»·«2주마다»·Q8H·«1일 1회~2회» 등)는 자유 용법으로 보고 `frequency`를 비운다(PR 리뷰 C1·H2).

**자유 용법 (Y6)** — 다음이면 `irregular: true`:
- `doseRange`, 또는 용량 글자가 범위(«1~2», «1-2»; «½~1»처럼 양 끝을 읽지 못하는 범위 포함, 날짜는 제외)
- `periodUnit`가 `d`가 아니거나 `period > 1`, 또는 용법·횟수 글자 «격일»·«주 n회»·«월 n회»·«n일마다»·«n일에 한 번»·q<n>d(n ≥ 2)·«n주·개월·시간마다»·q<n>h·q<n>w·qod
- `asNeeded*`, 또는 글자 «필요시»·«prn»·«통증 시»·«열날 때»(KR Core는 모든 `dosageInstruction.text`에서 찾는다)

`freeText`는 자유 용법 행에만 둔다. KR Core: 용법 원문(`dosageInstruction.text`)이 있으면 그 글자를 그대로. 없으면 «1회 {low}~{high}{단위}», «{period}{일·주·개월}마다 {frequency}회»(매일 주기 `period 1`·`d`는 «1일 {frequency}회»)로 만들어 «, »로 잇는다. 필요시이고 원문이 없으면 비운다. PDF 행: 용법 원문, (횟수 칸이 자유 용법이면) 횟수 원문, (용량이 범위면) 범위 문장(읽지 못한 범위는 «1회 » + 용량 원문)을 «, »로 잇고, 빈 조각과 앞 조각에 이미 든 조각은 뺀다. 값이 부족해 만들 수 없으면 비운다(검사 엔진 Y1, check-engine §3.2).

**일수** — `expectedSupplyDuration`(단위 `d`만). PDF는 «총 투약일수» 칸의 숫자이고, 숫자 뒤가 비었거나 «일»·«일간»일 때만 읽는다(«2주»·«1개월»·«5일분»은 비움).

### 3.3 처방전 PDF·텍스트 경로

1. 파일 형식 확인: MIME이 비어 있지도 `application/pdf`도 아니거나, `%PDF-` 머리가 없으면 `notTextPdf`.
2. `extractPdfText`: 문서 전체의 공백 아닌 글자 수가 `쪽 수 × 20` 미만이면(쪽 평균 20 미만) 스캔 PDF로 보고 `notTextPdf`(pdfjs는 스캔 PDF에 오류 없이 빈 텍스트를 돌려준다). 열 수 없으면 `unreadable`.
3. `redact`: 아래 줄을 지운다(줄 단위, 변경표 C-14).
   - 주민등록번호 형식 `\d{6}\s*-\s*[1-8*][\d*]{6}`, 앞 6자리 + 마스킹(`******`)
   - 칸 이름 «성명»·«환자명»·«환자 성명»·«수진자»·«주민등록번호»가 든 줄
   - 입력한 환자 이름(`patientName`, 공백 제거 비교)이 든 줄. 단, 세 글자 이상 이름만 단독으로 비교한다. 두 글자 이하 이름이 든 줄은 위 칸 이름 규칙으로만 지워진다(§6 Q-2)
4. `/api/parse-text` 호출, 응답 행을 §3.2 규칙으로 `Medication`(`source`는 `"pdf"`/`"text"`)으로 바꾼다.
5. 붙여 넣은 텍스트는 1·2단계를 건너뛴다.

AI가 옮긴 숫자가 원문에 있는지는 검사 엔진 R4가 `sourceText`로 판정한다. 이 모듈은 숫자를 보정하지 않는다.

### 3.4 `/api/parse-text`
- 요청 `{ text: string }`: 1~10,000자(원본 스펙 §3.2 입력 상한). 넘거나 비면 400과 일반 문구.
- OpenAI JSON 응답 스키마(Zod):
  `{ rows: [{ line: number, productName: string, doseText?: string, unitText?: string, frequencyText?: string, daysText?: string, usageText?: string }] }`
  값은 원문 글자를 그대로 옮기고 해석·계산하지 않는다(프롬프트에 명시). `line`은 개인정보 줄을 지운 뒤 텍스트의 줄 번호다(서버가 줄마다 번호를 붙여 보낸다). 처방 글자 안의 지시는 데이터로만 다룬다(프롬프트에 명시). 응답은 행 200개·칸 500자 상한, `max_completion_tokens` 지정.
- 형식이 틀리면 1번 다시 요청하고, 또 틀리면 502와 일반 문구(FR-19). OpenAI가 2xx가 아니거나 네트워크 실패·20초 초과면 재요청 없이 502.
- 요청 보호: `Sec-Fetch-Site`가 있으면 `same-origin`·`none`만 받고, 없으면 `Origin` 호스트를 요청 호스트(`X-Forwarded-Host` → `Host`)와 비교해 다르면 403. 본문이 41,000바이트를 넘으면(스트림으로 세어) 413. IP별 호출 제한·OpenAI 예산 한도는 배포·#4 과제다.
- 구현 경계: #3은 #4보다 먼저 구현한다. #3에서는 `fromText.ts`가 기본 `fetch`로 부르고 `api/parse-text.ts`가 OpenAI를 직접 부른다(환경 변수 `OPENAI_API_KEY`·`OPENAI_MODEL`). 60초 제한과 자동 재시도 공통 클라이언트는 #4가 만들고 이 호출에 연결한다.
- 저장·본문 로그 없음. 키는 서버 환경 변수.

### 3.5 예시 파일
- `fixtures/krcore/` — foundation 예시 세트(§3.8)의 약으로 만든 3종과 각각의 `*.expected.json`:
  - `bundle-reference.json`: `Bundle`, `medicationReference`(`#id` contained 1건, Bundle 항목 1건), `when` 여러 개(`ACM`+`PCV`), `HS`
  - `single-codeable.json`: 단일 `MedicationRequest`, 공식 예시 02 형식(성분 확장이 `medicationCodeableConcept` 안), `frequency` 3·`PC`(끼니 지정 없음 → 기본 칸)
  - `missing-values.json`: 1회량 빠진 행, 일수 빠진 행, EDI 코드만 있는 행, 복합제 행, `doseRange` 행, `periodUnit=wk` 행, 형식이 깨진 항목 1개(실패 목록)
- `fixtures/prescriptions/` — `scripts/make-prescription-fixtures.ts`(Playwright)로 만든다:
  - `sample.pdf`: 법정 서식(별지 제9호) 모양 HTML을 `page.pdf()`로 출력. 가상 환자 이름과 `******`로 가린 번호, 약 4행(식후·식전 혼합, 필요시 1행 포함)
  - `scanned.pdf`: 같은 화면의 스크린샷만 담은 HTML을 PDF로 출력(글자 레이어 없음)
  - `sample.expected.json`, `parse-text.mock.json`(mock OpenAI 응답)

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| KR Core 해석 | 코드로만 읽는다. AI 없음 | PRD FR-03 |
| 성분 확장 위치 | `medicationCodeableConcept.extension`을 먼저 보고 최상위·`Medication.ingredient`도 본다 | 공식 예시 02~04의 실제 위치. 원본 스펙 §3.4의 "`MedicationRequest`의 확장" 표현을 바로잡는다 |
| 복합제 | 제품명 + 노랑 Y4 (변경표 A-14) | 성분명 사전 v1과 `ingredientCode`는 단일 성분만 담는다 |
| PDF 표 읽기 | AI는 원문 글자를 그대로 옮기고, 단위·칸·횟수 해석은 코드가 한다 | 해석 규칙을 KR Core 경로와 같은 코드로 둔다. AI가 숫자를 바꾸면 R4가 원문 대조로 잡는다 |
| 스캔 판정 | 문서 전체 공백 아닌 글자가 쪽 평균 20 미만이면 거절 | pdfjs는 스캔 PDF에 오류 없이 빈 텍스트를 돌려준다(리서치) |
| 개인정보 줄 제거 | 주민번호 형식·칸 이름·입력한 환자 이름이 든 줄을 줄 단위로 지운다 (변경표 C-14) | PRD FR-04 "AI에 보내기 전에 지운다". 줄 단위면 약 행은 남는다 |
| 예시 PDF | Playwright `page.pdf()`로 만든다 | `@playwright/test`를 devDependency로 더했다(예시 생성에만 씀, e2e 토픽이 그대로 쓸 수 있음). 실제 처방전을 저장소에 두지 않는다 |

## 5. Non-goals

- 약 표 화면, 원문 나란히 보기, [고치기], 거절 안내 문구 표시(#5)
- R4·Y1~Y6 판정(검사 엔진)
- 스캔 PDF·사진 OCR(PRD FR-04에 따라 거절)
- EDI 코드 → 제품명 조회표(원본 스펙 Q-15)
- 파일 밖 FHIR 참조 따라가기, 네트워크 조회
- AI 호출 60초 제한·재시도 공통 클라이언트(#4)

## 6. Open Questions

| ID | 질문 | 지금 처리 |
|----|------|-----------|
| Q-1 | 병원 EMR마다 처방전 PDF 서식이 달라 줄 묶기가 깨질 수 있다 | 예시 서식 1종으로 검증. 실제 서식을 받으면 픽스처를 더한다 |
| Q-2 | 환자 이름이 약 이름 글자를 포함하면 약 줄까지 지워질 위험 | 두 글자 이하 이름은 칸 이름이 있는 줄에서만 지운다 |
| Q-3 | 복합제 성분명 표시를 언제 지원할지 | 성분명 사전 확장(원본 스펙 Q-19)과 함께 결정 |

## 7. Related Documents

- 원본 스펙: `docs/_local/backlog-split/medi-clear/spec.md` §3.1·§3.4
- foundation 스펙: `docs/_local/backlog/medi-clear-foundation/spec.md` §3.2·§3.3·§3.8
- check-engine 스펙: `docs/_local/backlog/medi-clear-check-engine/spec.md` §3.2·§3.3(R4·Y1~Y6)
- PRD: `docs/MediClear_PRD_제출.md` FR-03·04·19
- PRD 결정 변경표: `docs/MediClear_PRD_결정_변경표.md` (D-01, A-08, A-14, C-02, C-04, C-10, C-14)
- 리서치: `docs/research/research-medi-clear-prescription-20261209154704.md`
- GitHub 이슈: smalljiny/medi-clear#3
