# medi-clear-pipeline Spec

**Status**: Draft
**Date**: 2026-12-09
**Author**: @smalljiny

> **Scope**: PRD FR-05(책자 정리)·FR-07(AI 번역·역번역)·FR-19(오류 처리). `api/organize.ts`·`api/translate.ts`와 서버 공통 호출 모듈, 브라우저 공통 AI 클라이언트(호출마다 60초), 입력에서 확인 화면 상태까지의 처리 흐름 `src/pipeline/`을 만든다. 원본 스펙 `docs/_local/backlog-split/medi-clear/spec.md`(이하 "원본 스펙") §3.1·§3.2·§3.3(처리·검사 순서)을 구체화한다. 도메인 계약은 foundation 스펙 §3.2, 판정은 check-engine 스펙을 따른다. GitHub 이슈 #4.

## 1. Overview

### 1.1 Background
AI는 메모 정리(쉬운 한국어, 항목 나누기, 근거 줄)와 자유 문장 번역·역번역만 한다. 판정은 검사 엔진이 코드로 한다(PRD 9장). AI가 만든 환자용 퇴원 안내에는 환각·새 약 추가 같은 위해 가능 문제가 실측돼 있다(리서치 보고서). 그래서 정리 응답마다 근거 줄을 받고, 역번역은 원문 없이 따로 호출해 검사 엔진이 비교할 수 있게 한다.

### 1.2 Purpose
- `/api/organize`, `/api/translate`와 서버 공통 OpenAI 호출(형식 강제, 형식 오류 1회 재요청)
- 브라우저 공통 AI 클라이언트 `callApi`(호출마다 60초, 오류 분류, 선택적 1회 재시도)
- prescription 연결(prescription §3.4 구현 경계): `src/prescription/fromText.ts`의 호출을 `callApi`로 바꾸고, `api/parse-text.ts`를 서버 공통 모듈 `api/_lib/openai.ts`로 옮긴다(§3.5)
- `runPipeline`: 정리 → 문장 만들기 → 단계 A → 번역 → 역번역 → 단계 B → 확인 화면 상태
- `retrySentence`: 실패한 문장 하나만 다시 처리

### 1.3 Coupling Rationale
두 API는 같은 서버 호출 모듈을 쓰고, 처리 흐름은 두 API의 응답 형식과 공통 클라이언트에 직접 의존한다. API만 먼저 병합하면 부르는 곳이 없고, 흐름만 먼저 병합하면 응답 형식이 정해지지 않는다.

## 2. Goals

| ID | 목표 | 검증 기준 |
|----|------|-----------|
| L1 | `/api/organize` (FR-05) | mock OpenAI 응답으로 메모 줄 번호가 문장의 `evidence.lines`로 옮겨지는지 확인(예시 세트 10건). 15개 목록에 없는 `code`는 `null`이 된다. 형식이 깨진 응답이면 1번 다시 요청하고, 또 깨지면 502. 메모 0자·4,000자 초과는 400 |
| L2 | `/api/translate` (FR-07) | `docs/deploy.md`에 세 API의 WAF 규칙 값(§3.1)이 있다. forward·back을 mock으로 테스트. **back 요청 본문(OpenAI로 가는 요청)에 그 문장의 한국어 원문이 없다**(PRD 11장 단위 테스트). 문장 상한(forward 300자, back 1,200자 — D11) 초과·61개 이상·빈 목록은 400. forward 번역문에 한글이 남으면 번역되지 않은 것으로 보아 실패 목록에 넣는다. 응답에서 빠진 `id`는 실패 목록으로 돌려준다 |
| L3 | 공통 AI 클라이언트 (FR-19) | 가짜 타이머로 60초가 지나면 호출을 중단하고 `timeout`. `retries: 1`이면 `aiFailed`·`timeout`·`network`에 새 60초로 1번 다시 시도하고 `badRequest`·`rateLimited`에는 다시 시도하지 않는다. HTTP 429 → `rateLimited`, 429가 아닌 4xx → `badRequest`, 5xx → `aiFailed`, fetch 실패 → `network` |
| L4 | 처리 흐름 | mock API로 예시 세트 10건이 확인 화면 상태(`{ input, sentences, removed, results }`)가 된다. 정리가 실패하거나 60초를 넘기면 `{ ok: false, error }`를 돌려주고 입력을 바꾸지 않는다. 번역 실패 묶음의 문장은 `forwardFailed`, 역번역 실패 문장은 `backFailed`이고 다른 문장은 정상 진행한다. `onProgress`가 단계와 완료 문장 수를 알린다 |
| L6 | prescription 연결 | prescription P5 테스트가 바뀐 호출 경로로 그대로 통과한다. `parsePrescriptionText`가 60초 초과에 `{ ok: false, reason: "timeout" }`, 429에 `"rateLimited"`를 돌려준다. `api/parse-text.ts`가 `callStructured`를 쓴다 |
| L5 | 문장 다시 시도 | `retrySentence`가 그 문장 하나만 번역·역번역·단계 B를 다시 하고, 다른 문장의 `translated`·`backTranslated`·`results`는 그대로다. 성공하면 `translateState: "ok"`, 확인 상태는 "확인 전" |

## 3. Architecture

### 3.1 서버 (`api/`, Vercel 함수, `maxDuration: 60`)

**공통 `api/_lib/openai.ts`** — `callStructured({ schema, name, system, user })`
- `fetch`로 OpenAI Responses API(`POST /v1/responses`)를 부른다. `text.format = { type: "json_schema", name, strict: true, schema: z.toJSONSchema(schema) }`.
- 응답 텍스트를 `JSON.parse` 뒤 Zod로 다시 검증한다. 거절(refusal), 중단(`status: "incomplete"`), 파싱·검증 실패는 형식 오류다.
- 형식 오류면 1번 다시 요청하고, 또 오류면 `{ ok: false }` → 라우트가 502와 일반 문구를 돌려준다. OpenAI가 오류(4xx·5xx·연결 실패)를 내도 502다.
- 요청에 `store: false`와 경로별 출력 토큰 상한(`max_output_tokens`: parse-text 20,000, organize 16,000, translate forward 48,000·back 84,000)을 넣는다. 상한 초과로 `incomplete`이면 형식 오류다.
- 키 `OPENAI_API_KEY`, 모델 `OPENAI_MODEL`(서버 환경 변수). 요청 본문·응답 본문을 로그·저장하지 않는다. 오류 응답에는 일반 문구만 담는다.
- 입력 검증 실패는 400과 일반 문구. 시간 제한은 클라이언트가 맡는다(§3.2).

**`api/organize.ts`**
- 요청 `{ memo: string }` — 1~4,000자(공백뿐이면 400). 서버가 줄마다 `n: ` 번호(0부터, D1)를 붙여 보낸다(빈 줄도 번호를 센다. 확인 화면의 줄 번호와 같다).
- 응답 스키마: `{ sentences: [{ section: "myMeds"|"myCondition"|"todo"|"dont"|"callIf"|"nextVisit", ko: string, lines: number[], code: string | null }] }`.
- system 지시(요지): 메모를 항목으로 나누고 쉬운 한국어로 다듬는다. 메모에 없는 내용·약·숫자를 더하지 않는다. 숫자와 금지 표현(하지 마세요·금지)을 바꾸지 않는다. 문장마다 근거 줄 번호를 단다. 아래 교육 문장과 뜻이 같으면 그 코드를 쓴다 — FR-02 15개의 코드와 한국어 문장(foundation `ko.json` `education`)을 함께 보낸다.
- 15개 목록에 없는 `code`는 서버가 `null`로 바꾼다. `lines`의 값이 메모 줄 범위 밖이어도 그대로 돌려준다(검사 엔진 R1이 빨강으로 판정). 모델 출력은 문장 200개, `ko` 1,000자, `lines` 100개를 넘으면 형식 오류다.

**`api/translate.ts`**
- 요청 `{ direction: "forward" | "back", lang: "en"|"zh"|"vi"|"th", items: [{ id: string, text: string }] }` — `items` 1~60개, `text`는 forward 1~300자·back 1~1,200자(D11: 번역문은 한국어보다 길다). 본문 상한은 큰 쪽 기준 301,000바이트.
- 응답 `{ items: [{ id, text }], failedIds: string[] }`. AI 응답에서 빠졌거나 요청에 없던 `id`는 버리고, 요청 `id` 중 응답에 없는 것, 번역문이 공백뿐인 것, forward 번역문에 한글이 남은 것은 `failedIds`에 넣는다(한국어가 back 요청에 실리지 않게 한다, FR-07).
- forward 지시: 한국어 → 환자 언어. 숫자는 아라비아 숫자로 쓰고(변경표 C-05) 단위를 바꾸지 않는다. 쉬운 말로 쓴다.
- back 지시: 환자 언어 → 한국어. 요청에는 번역문과 `id`만 담는다. 한국어 원문은 클라이언트가 보내지 않으며 서버도 받지 않는다(FR-07).

**요청 수 제한** — Vercel WAF Rate Limit 규칙: `/api/organize`·`/api/translate`·`/api/parse-text` 각각 IP당 60초 고정 창 30회, 초과 시 429(원본 스펙 §3.2). 대시보드 규칙이므로 `docs/deploy.md`에 규칙 값과 설정 순서를 적는다.

### 3.2 클라이언트 공통 (`src/pipeline/aiClient.ts`)
- `callApi<T>(path, body, schema, { retries: 0 | 1 }): Promise<{ ok: true, data: T } | { ok: false, error: { kind: "badRequest" | "rateLimited" | "aiFailed" | "timeout" | "network" } }>`.
- 호출마다 `AbortController`로 60초(호출 시작부터 응답 본문을 다 읽을 때까지). 다시 시도는 새 60초.
- 응답 본문도 Zod로 검증하고, 틀리면 `aiFailed`.
- HTTP 429 → `rateLimited`, 429가 아닌 4xx → `badRequest`, 5xx → `aiFailed`, fetch 실패 → `network`.
- `retries: 1`이면 `aiFailed`·`timeout`·`network`일 때만 1번 다시 시도한다.
- 정리(`/api/organize`)는 `retries: 0`(서버가 형식 오류를 이미 다시 요청했고, 시간 초과를 다시 기다리게 하지 않는다), 번역·역번역은 `retries: 1`, `/api/parse-text`는 `retries: 0`.

### 3.3 처리 흐름 (`src/pipeline/`)

**`build.ts` — 문장 만들기** (원본 스펙 §3.2 근거 유형)
- 체크한 코드 → FR-02 묶음으로 `section`을 정한다: 어떻게 먹나·보관 → `myMeds`, 하면 안 되는 것 → `dont`, 이상하면 → `callIf`(매핑은 `src/pipeline/educationSections.ts`). `kind: "phrase"`, `evidence: { type: "checked", code }`, `ko`는 그 코드의 한국어 문장, `translateState: "notNeeded"`. `id = "c:<code>"`.
- 정리 결과 → `code`가 있으면 `kind: "phrase"`(최종 한국어는 그 코드의 문장, `translateState: "notNeeded"`), 없으면 `kind: "free"`. `evidence: { type: "memo", lines }`. `aiTranslated`는 `free`만 `true`. `id = "m:<순번>"`.
- 약 표 행 → `irregular`가 아니면 `fillDose`로 `kind: "dose"`(실패해도 문장은 만들고 결과는 검사 엔진 Y1·DATA), `irregular`이면 `freeText`로 `kind: "free"`. `freeText`가 비어 있으면 `ko: ""`인 `free` 문장(`forwardFailed`)을 만든다. recheck가 freeText를 비울 때와 같은 표현이며, 약 표 행 Y1과 단계 B Y5가 확인을 막는다. 의료진이 용법 문장을 입력하면 check-engine `recheck`가 이 문장을 다시 만들고 §3.3 `retrySentence`로 번역한다. `dose`·자유 용법 문장의 `section`은 `myMeds`. `evidence: { type: "prescription", medIndex }`. `id = "d:<medIndex>"`.
- 모든 문장은 `status: "pass"`, `reasons: []`, `confirmed: false`로 시작한다. 같은 검수 문장 합치기는 `checkStageA`가 한다(check-engine §3.1).

**`run.ts` — `runPipeline(input, { api, onProgress })`**
1. 정리: `callApi("/api/organize", …, retries 0)`. 실패하면 `{ ok: false, error }`. 입력은 바꾸지 않는다(입력 화면 유지·[다시 시도] 표시는 #5).
2. `build` → `checkStageA(state)`.
3. 번역 대상은 `ko`가 1~300자인 `free` 문장이다. 300자를 넘는 문장은 보내지 않고 바로 `forwardFailed`로 둔다(검사 엔진 Y5, 의료진이 [고치기]로 줄이거나 [빼기]). 번역 대상이 0개면 번역·역번역 호출을 하지 않는다. 대상 문장을 등장 순서대로 10개씩 묶어 forward를 부른다(동시에 최대 3개 묶음). 묶음 호출이 실패하면 그 묶음의 모든 문장이 `forwardFailed`, `failedIds`의 문장도 `forwardFailed`. 번역문이 비었거나 한글이 남았으면 `forwardFailed`(FR-07). forward가 성공한 문장 중 번역문이 1~1,200자인 것만 같은 방식으로 back을 부르고, 넘으면 보내지 않고 `backFailed`. back이 실패하면 `backFailed`. 성공하면 `translateState: "ok"`(변경표 C-15).
4. `free` 문장마다 `checkStageB(state, id)`. 실패 상태의 처리(실행하는 검사·Y5)는 check-engine §3.4 표를 따른다.
5. `{ ok: true, state }`. 번역 실패 문장이 있어도 확인 화면으로 간다(원본 스펙 §3.3 5단계).
- `onProgress(progress)`: `progress`는 `{ stage: "organize" | "check" | "done" }` 또는 `{ stage: "translate" | "back", done, total }`. 번역·역번역 단계는 시작에 `done: 0`, 묶음이 끝날 때마다 누적 문장 수를 알린다(대상이 0개면 0/0 한 번).
- 같은 입력과 같은 API 응답이면 같은 `state`(문장 `id`·순서)가 나온다.

**`retry.ts` — `retrySentence(state, id, { api })`**
- 대상은 `free` 문장 하나다(`phrase`·`dose`면 아무것도 하지 않고 그대로 돌려준다).
- 실행 단계: `translateState`가 `backFailed`이고 `translated`가 있으면 back만 다시 한다. 그 밖(`forwardFailed`, [고치기]로 `ko`가 바뀐 `ok`·`notNeeded` 문장)은 `translated`·`backTranslated`를 비우고 forward → back을 한다. 300자 초과는 §3.3 3단계 규칙대로 `forwardFailed`, 번역문 1,200자 초과는 back 없이 `backFailed`(둘 다 호출하지 않으므로 `error` 없음). `backFailed`여도 `translated`에 한글이 있으면 forward부터 다시 한다.
- 각 호출은 `retries: 1`. forward가 실패하면 `translateState: "forwardFailed"`(번역 필드는 빈 채), back이 실패하면 `"backFailed"`(`translated`는 유지, `backTranslated`는 빈 채), 둘 다 성공하면 `"ok"`.
- 성공·실패와 관계없이 마지막에 `checkStageB(state, id)`를 실행한다. 단계 B는 그 문장의 이전 단계 B 결과를 새 결과로 바꾸고 단계 A 결과는 남긴다(check-engine §3.1·§3.4).
- 반환: `{ state, error? }` — 새 `state`(그 문장의 `confirmed: false`, 다른 문장은 그대로)와, 실패했으면 마지막 호출의 오류 `kind`. 예외를 던지지 않는다.
- [고치기]로 `free` 문장이 바뀐 뒤의 번역 다시 요청도 이 함수를 쓴다(check-engine §3.5).

### 3.4 검증 장치
- `fixtures/api/organize/exNN.json`(예시 세트 10건의 mock 정리 응답), `fixtures/api/translate/exNN.{forward,back}.json`, `fixtures/api/broken.json`(스키마에 맞지 않는 응답).
- 서버 테스트: `fetch`를 mock해 OpenAI 요청 본문을 검사한다(back에 원문 없음, organize에 줄 번호·15개 목록 있음). 클라이언트 테스트: `fetch`와 타이머를 mock한다.
- mock 응답은 실제 AI 품질을 보증하지 않는다. 실제 모델로 예시 세트를 돌려 보는 것은 수동 확인이다(§6 Q-1).

### 3.5 prescription 연결
- `src/prescription/fromText.ts`: `fetch` 직접 호출을 `callApi("/api/parse-text", …, { retries: 0 })`로 바꾼다. 반환 `reason`은 `callApi` 오류 `kind`를 그대로 쓴다: `"badRequest" | "rateLimited" | "aiFailed" | "timeout" | "network"`(prescription §3.1의 세 가지에 `rateLimited`·`timeout`을 더한다). 429가 아닌 4xx는 모두 `badRequest`다(D8: 처방 테스트의 404 포함).
- `api/parse-text.ts`: OpenAI 직접 호출을 `callStructured`로 바꾼다. 요청·응답 스키마와 400·502 동작은 prescription §3.4 그대로다.
- 처방 파싱 규칙(단위·칸·자유 용법 변환, 개인정보 줄 제거)은 바꾸지 않는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| OpenAI 호출 방식 | SDK 없이 `fetch` + Responses API Structured Outputs(strict) + `z.toJSONSchema` | SDK는 기본 재시도 2번·시간 제한 10분으로 앱 규칙(호출당 60초, 재시도 1번)과 겹친다(리서치). 새 라이브러리를 더하지 않는다 |
| 재시도 위치 | 형식 오류는 서버가 1번 다시 요청. 시간 초과·네트워크는 클라이언트가 번역만 1번 다시 시도, 정리는 다시 시도하지 않는다 | 원본 스펙 §3.3. 정리까지 클라이언트가 다시 시도하면 대기가 2분을 넘는다 |
| 번역 묶음 | 10문장씩, 동시에 3개. 묶음 실패면 그 묶음 문장만 실패 상태 (변경표 C-15) | 문장마다 호출하면 분당 30회 제한에 걸리고, 한 번에 보내면 한 번 실패로 전체가 실패한다 |
| 역번역 원문 차단 | back 요청은 번역문과 `id`만 | PRD FR-07, 테스트로 고정 |
| 교육 문장 치환 | AI가 코드를 고르고 목록 밖 코드는 서버가 지운다 | PRD FR-05. 치환의 옳고 그름은 검사 엔진이 근거 메모와 대조한다 |
| 요청 수 제한 | Vercel WAF 규칙 + 문서 | 모든 요금제에서 쓸 수 있고 코드가 없다(리서치) |
| 함수 시간 | `maxDuration: 60` | 클라이언트 60초 제한과 같게 해 끊긴 호출이 서버에서 오래 돌지 않게 한다 |

## 5. Non-goals

- 입력·확인 화면, 진행 표시, [다시 시도] 버튼 UI(#5)
- 판정 규칙(check-engine), 처방 파싱 규칙(prescription — 호출 경로 연결 §3.5만 이 토픽), 환자 질문 번역 `/api/question`(#6)
- 응답 스트리밍
- 프롬프트 품질 자동 평가. 실제 모델 확인은 예시 세트 수동 확인

## 6. Open Questions

| ID | 질문 | 지금 처리 |
|----|------|-----------|
| Q-1 | 사용할 OpenAI 모델과 비용 | `OPENAI_MODEL`로 바꿀 수 있게 하고 예시 세트로 고른다 |
| Q-2 | 태국어·베트남어 번역 품질 | 역번역과 검사로 잡고 "AI 번역" 표시를 유지한다(변경표 4장 확인 요청 6) |
| Q-3 | 묶음 크기 10·동시 3이 적당한지 | 예시 세트 실측으로 조정한다 |

## 7. Related Documents

- 원본 스펙: `docs/_local/backlog-split/medi-clear/spec.md` §3.1·§3.2·§3.3
- foundation 스펙 §3.2·§3.4, check-engine 스펙 §3.1·§3.4·§3.5, prescription 스펙 §3.4
- PRD: `docs/MediClear_PRD_제출.md` FR-05·07·19, 9장, 11장
- PRD 결정 변경표: `docs/MediClear_PRD_결정_변경표.md` (C-05, C-15)
- 리서치: `docs/research/research-medi-clear-pipeline-20261209160000.md`
- GitHub 이슈: smalljiny/medi-clear#4
