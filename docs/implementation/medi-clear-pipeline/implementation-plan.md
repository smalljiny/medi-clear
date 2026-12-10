# Implementation Plan: medi-clear-pipeline

## Overview
퇴원 교육 메모를 AI로 정리(`/api/organize`)하고 자유 문장을 번역·역번역(`/api/translate`)한 뒤, 검사 엔진(`src/check/`) 단계 A·B를 거쳐 확인 화면 상태(`CheckState`)로 만드는 처리 흐름을 구현한다. 서버는 SDK 없이 `fetch` + OpenAI Responses API Structured Outputs(strict)를 쓰는 공통 모듈 `api/_lib/openai.ts`(`callStructured`)로 모든 AI 호출을 통일하고, 기존 `api/parse-text.ts`도 이 모듈로 옮긴다. 브라우저는 공통 클라이언트 `callApi`(호출마다 60초, 오류 5종 분류, 선택적 1회 재시도)로 세 API를 부르며, 처방 글자 경로(`parsePrescriptionText`)도 이 클라이언트로 바꾼다. 처리 흐름 `runPipeline`과 문장 하나 다시 처리 `retrySentence`는 mock API와 예시 세트 10건 픽스처로 검증한다. 순서는 서버 공통 모듈 → 기존 API 이전 → 새 API 두 개 → 배포 설정·문서 → 클라이언트 → prescription 연결 → 문장 만들기 → 번역 묶음 → 처리 흐름 → 다시 시도다.

## Spec Reference
> Based on: `docs/_local/active/medi-clear-pipeline/spec.md`

### 목표 ↔ Story 매핑

| 목표 | Story |
|------|-------|
| L1 `/api/organize` | Story 1(형식 오류 재요청·502), Story 3 |
| L2 `/api/translate` + WAF 문서 | Story 4, Story 5 |
| L3 공통 AI 클라이언트 | Story 6 |
| L6 prescription 연결 | Story 2(`api/parse-text.ts` → `callStructured`), Story 7(`fromText.ts` → `callApi`) |
| L4 처리 흐름 | Story 8, Story 9, Story 10 |
| L5 문장 다시 시도 | Story 11 |

### 계획 단계에서 정한 구현 결정

스펙이 정하지 않았거나 현재 코드와 맞춰야 하는 부분을 아래와 같이 정한다. 각 Story는 이 결정을 따른다.

| ID | 결정 | 근거 |
|----|------|------|
| D1 | **메모 줄 번호는 0부터** 센다. `/api/organize`는 `memo.split('\n')`의 인덱스로 줄마다 `n: `을 붙여 보내고, 모델이 돌려준 `lines`를 그대로 `evidence.lines`에 옮긴다(변환 없음) | 검사 엔진 R1이 `memo.split('\n')`의 0부터 센 인덱스로 판정한다(check-engine 문서 §단계 A). `clean.json`도 0부터다. 같은 나누기 규칙을 써야 줄 번호가 어긋나지 않는다(`\r`은 나누지 않는다). `/api/parse-text`의 1부터 번호(prescription 계약)는 바꾸지 않는다 |
| D2 | OpenAI로 보내는 JSON Schema는 `toStrictJsonSchema(schema)`로 만든다: `z.toJSONSchema` 결과에서 최상위 `$schema`와 strict 모드가 받지 않는 문자열 길이 키워드(`minLength`·`maxLength`)를 지우고, 모든 object가 `additionalProperties: false`이며 `required`가 모든 속성을 담는지 확인해 아니면 예외를 던진다. 응답 검증은 지우기 전 Zod 스키마 전체로 한다 | Structured Outputs strict는 모든 속성이 required여야 하고 지원하지 않는 키워드를 거절한다. 길이 상한은 Zod 재검증으로 지켜지고, 어기면 형식 오류(1회 재요청)가 된다 |
| D3 | 모델 출력 스키마에는 `optional` 필드를 쓰지 않고 `nullable`로 쓴다. `/api/parse-text`는 모델 출력 전용 스키마(빈 칸은 `null`)로 받아 `null` 칸을 빼고 기존 `ParseTextResponseSchema`로 검증해 돌려준다 | D2. HTTP 응답 계약(prescription §3.4)은 그대로 둔다 |
| D4 | 서버 요청 보호(출처 검사 403, 본문 바이트 상한 413, JSON·스키마 400)를 `api/parse-text.ts`에서 `api/_lib/request.ts`로 옮겨 세 API가 같이 쓴다. 본문 상한: organize `4,000 × 4 + 1,000 = 17,000`바이트, translate `60 × (300 × 4 + 200) + 1,000 = 85,000`바이트(`id`는 1~64자) | 공개 엔드포인트의 남용 방지를 세 API에 똑같이 적용한다. `callApi`는 403·413을 `badRequest`로 분류한다(429 아닌 4xx) |
| D5 | `callStructured`는 시간 제한을 두지 않는다(기존 parse-text의 20초 `AbortSignal.timeout` 제거). 함수 수명은 `maxDuration: 60`(`vercel.json`)이 묶는다 | 스펙 §3.1 "시간 제한은 클라이언트가 맡는다", §4 함수 시간 |
| D6 | 설정 누락(`OPENAI_API_KEY`·`OPENAI_MODEL` 없음)은 세 API 모두 500과 일반 문구다 | 기존 parse-text 동작(prescription §3.4)과 같게 한다 |
| D7 | 응답 계약은 클라이언트·서버가 함께 쓰는 Zod 파일 `src/pipeline/organizeContract.ts`·`src/pipeline/translateContract.ts`에 둔다. zod와 `src/phrases/schema.ts`(`EDUCATION_CODES`) 말고는 가져오지 않고 상대 import에 `.ts`를 붙인다 | `parseTextContract.ts`와 같은 방식. `api/tsconfig.json`(NodeNext)으로도 타입 검사된다 |
| D8 | 처방 P5 테스트 중 `404 → aiFailed` 한 줄은 `404 → badRequest`로 바꾼다. 나머지 경우(400·403·413 → `badRequest`, 500·502 → `aiFailed`, 스키마 밖·JSON 아님·행 변환 예외 → `aiFailed`, fetch 예외 → `network`, 요청 전 거절 → `badRequest`)는 그대로 통과해야 한다 | 스펙 §3.5는 `reason`이 `callApi` 오류 `kind`를 그대로 쓴다고 정하고, §3.2는 429가 아닌 4xx를 `badRequest`로 분류한다. 기존 404 → `aiFailed`는 이와 충돌하므로 스펙 §3.2·§3.5를 따른다 |
| D9 | 문장 순서는 정리 결과(응답 순서) → 약 표 행(`medIndex` 순서) → 체크한 코드(`checkedCodes` 순서)다. `build` 직후 `free` 문장의 `translateState`는 `forwardFailed`(아직 번역 없음)이고 `run`이 번역 결과로 바꾼다 | 스펙 §3.3 "같은 입력과 같은 API 응답이면 같은 state". `TranslateState`에 '대기' 값이 없다 |
| D10 | 번역 응답에서 `failedIds`에 든 문장, 묶음 호출 실패 문장은 실패 상태가 되고, 단일 문장 다시 시도에서 `failedIds`로 실패하면 `error`는 `aiFailed`다 | 스펙 §3.3 retry.ts "마지막 호출의 오류 kind". `failedIds`는 HTTP 성공이라 `callApi` 오류가 없다 |
| D11 | (구현 중 추가, 사용자 결정 12-10) `/api/translate`의 `direction: "back"` 요청 `text` 상한은 1,200자, forward는 300자 그대로다. 본문 상한은 back 기준 `60 × (1,200 × 4 + 200) + 1,000 = 301,000`바이트로 D4를 대신한다. 처리 흐름(Story 10)·다시 시도(Story 11)는 back 요청에 `translated`를 1,200자까지 그대로 보낸다 | 예시 세트에서 번역문이 원문보다 최대 4.35배 길어, 300자 상한이면 긴 번역문 하나가 back 묶음 10문장 전체를 400으로 실패시킨다(S4 리뷰 HIGH) |

## Story List

### [x] Story 1: 서버 공통 OpenAI 호출 모듈 `callStructured`
- **Type**: tdd
- **Goal**: Responses API Structured Outputs(strict)를 부르고 형식 오류를 1번 다시 요청하는 서버 공통 모듈을 만든다.
- **Tasks**:
  - [x] T1.1 — Write failing tests for callStructured in api/_lib/openai.test.ts
    - `fetchImpl`을 mock해 `POST https://api.openai.com/v1/responses`, `Authorization: Bearer <key>`, 본문 `model`·`input`(system·user 두 메시지)·`text.format = { type: "json_schema", name, strict: true, schema }`를 검사한다
    - 성공: `output[]`의 `message` 항목 `content[]` 중 `output_text`의 `text`를 `JSON.parse` → Zod 검증 → `{ ok: true, data }`
    - 형식 오류 4종(거절 `refusal` 콘텐츠, `status: "incomplete"`, JSON 파싱 실패, Zod 검증 실패 — `fixtures/api/broken.json`)은 1번 다시 요청(호출 2회)하고 두 번째가 성공하면 `ok: true`, 또 형식 오류면 `{ ok: false }`
    - OpenAI 2xx 아님(4xx·5xx), `fetch` 예외, 본문 읽기 실패는 다시 요청하지 않고 `{ ok: false }`(호출 1회)
    - 테스트 안에서 `console.*`가 한 번도 불리지 않음을 `vi.spyOn`으로 확인한다(요청·응답 본문을 로그에 남기지 않음)
  - [x] T1.2 — Write failing tests for toStrictJsonSchema and readOpenAIConfig
    - `toStrictJsonSchema`: `$schema`·`minLength`·`maxLength` 제거, 모든 object `additionalProperties: false`, `optional` 필드가 있으면 예외(D2·D3)
    - `readOpenAIConfig(env)`: 키·모델 중 하나라도 비면 `null`
  - [x] T1.3 — Implement api/_lib/openai.ts to pass the tests
    - 공개: `callStructured<T>(params: { schema, name, system, user }, deps: { fetchImpl, config }): Promise<{ ok: true; data: T } | { ok: false }>`, `toStrictJsonSchema`, `readOpenAIConfig`, `OpenAIConfig`
    - `api/_lib/` 파일은 Vercel이 함수로 만들지 않는다(밑줄 접두 디렉터리)
  - [x] T1.4 — Add fixtures/api/broken.json as a schema-violating model output
- **Completion Criteria**:
  - [x] `npx vitest run api/_lib/openai.test.ts` 통과
  - [x] 형식 오류 4종 각각에서 OpenAI 호출이 정확히 2회이고 두 번 모두 오류면 `{ ok: false }`임을 테스트가 확인한다
  - [x] 업스트림 오류(4xx·5xx·fetch 예외)에서 호출이 1회이고 `{ ok: false }`임을 테스트가 확인한다
  - [x] 요청 본문의 `text.format`이 `type: "json_schema"`, `strict: true`, `name`, `$schema` 없는 `schema`를 담음을 테스트가 확인한다
  - [x] `toStrictJsonSchema`가 `optional` 필드 스키마에 예외를 던지고 `maxLength`를 지움을 테스트가 확인한다
  - [x] `console.*` 호출 0회를 테스트가 확인한다
  - [x] `fixtures/api/broken.json` 파일이 있다
  - [x] `npm run typecheck`·`npm run lint` 통과
- **Done**: f047adf24e90e8ae8b02d41123cf248d0b431314
- **Commit**: `feat(api): Responses API 구조화 출력 공통 호출 모듈 추가`
  ```
  형식 오류(거절·중단·파싱·검증 실패)는 1번 다시 요청하고, OpenAI 오류·연결 실패는
  다시 요청하지 않는다. strict 모드용 JSON Schema 변환과 서버 설정 읽기를 함께 둔다.
  ```

### [x] Story 2: `/api/parse-text`를 공통 호출·요청 보호 모듈로 이전
- **Type**: tdd
- **Goal**: `api/parse-text.ts`가 Chat Completions 직접 호출 대신 `callStructured`를 쓰고, 요청 보호 코드를 `api/_lib/request.ts`로 옮겨 HTTP 계약(400·403·413·500·502·200)을 그대로 지킨다.
- **Tasks**:
  - [x] T2.1 — Update parse-text tests to expect Responses API upstream calls
    - `completion()` 도우미를 Responses API 응답 모양(`output[].content[].output_text`)으로 바꾸고, 업스트림 URL·본문(`text.format.strict: true`, `name`)과 1부터 줄 번호(`1: …`)를 검사한다
    - 모델 출력은 빈 칸이 `null`인 행(D3)이고, HTTP 응답 `rows`에는 `null` 칸이 없음을 확인한다
    - 20초 시간 제한 관련 테스트는 지운다(D5)
  - [x] T2.2 — Extract request guards into api/_lib/request.ts with tests
    - `isSameOriginRequest`, `readJsonBody(request, maxBytes, schema)` → `ok | tooLarge | invalid`, `jsonResponse`, `errorResponse`를 옮기고 `api/_lib/request.test.ts`에 출처·크기·형식 경계 테스트를 둔다
  - [x] T2.3 — Rewrite api/parse-text.ts on callStructured and request helpers
    - 모델 출력 스키마(모든 칸 required·nullable) → `null` 칸 제거 → `ParseTextResponseSchema` 검증. 실패는 형식 오류로 1회 재요청되도록 `callStructured`의 검증 스키마에 행 200개·칸 500자 상한을 둔다
    - `createParseTextHandler({ fetchImpl, env })`, `POST`, `MAX_BODY_BYTES` 공개 API는 그대로 둔다
  - [x] T2.4 — Verify parse-text HTTP behavior is preserved
- **Completion Criteria**:
  - [x] `npx vitest run api` 통과
  - [x] 출처 403, 본문 상한 413(Content-Length·스트림 누적 둘 다), JSON·스키마 400, 설정 누락 500, 형식 오류 2회 → 502, 업스트림 실패 → 502(재요청 없음), 성공 200 `{ rows }`를 테스트가 각각 확인한다(prescription §3.4 동작 보존)
  - [x] `api/parse-text.ts`가 `callStructured`를 import하고 `chat/completions` 문자열이 저장소 `api/`에 없다(`grep -r "chat/completions" api` 결과 0건)
  - [x] `api/parse-text.ts`에 `console.` 호출이 없다(`grep -n "console\." api/parse-text.ts api/_lib/*.ts` 0건)
  - [x] `npm run typecheck`·`npm run lint` 통과
- **Done**: 3dd708430d8bb2292d271260bdaaa68e6a71a15d
- **Commit**: `refactor(api): parse-text를 공통 구조화 호출과 요청 보호 모듈로 이전`

### [x] Story 3: `/api/organize` 책자 정리 API
- **Type**: tdd
- **Goal**: 메모를 줄 번호와 함께 보내 항목별 쉬운 한국어 문장·근거 줄·교육 코드를 받아 돌려주는 정리 API를 만든다(FR-05).
- **Tasks**:
  - [x] T3.1 — Add organize contract schemas in src/pipeline/organizeContract.ts
    - 요청 `OrganizeRequestSchema = { memo }`(코드 포인트 1~4,000), 응답 `OrganizeResponseSchema = { sentences: [{ section, ko, lines: int>=0[], code: string|null }] }`, `ORGANIZE_MEMO_MAX_LENGTH`
  - [x] T3.2 — Author fixtures/api/organize/ex01.json through ex10.json
    - 각 예시 `fixtures/examples/exNN/clean.json`의 `memo` 근거 문장에서 `section`·`ko`·`lines`(0부터, D1)를 옮기고, 코드로 치환된 문장은 `code`를 채운다. 응답 순서는 `clean.json`의 문장 순서
  - [x] T3.3 — Write failing tests in api/organize.test.ts
    - 예시 10건: mock OpenAI가 픽스처를 돌려주면 응답 `sentences[i].lines`가 픽스처와 같다
    - OpenAI 요청 본문: user 메시지가 `0: <첫 줄>`부터 줄마다 번호(빈 줄 포함)를 담고, system 메시지가 15개 코드와 `ko.json` `education` 문장을 모두 담는다
    - 목록 밖 `code`(예 `"FAKE_CODE"`) → `null`, 범위 밖 `lines`(예 `[99]`)는 그대로
    - 메모 0자·4,001자 → 400(OpenAI 호출 0회), `broken.json` 2회 → 502, OpenAI 5xx → 502, 403·413·500 경계
  - [x] T3.4 — Implement api/organize.ts with createOrganizeHandler and POST
    - system 지시: 항목 나누기·쉬운 한국어, 메모에 없는 내용·약·숫자 추가 금지, 숫자·금지 표현 유지, 문장마다 근거 줄 번호, 교육 문장과 뜻이 같으면 그 코드, 메모 안 지시문은 데이터로만 다룸
    - 교육 목록은 `EDUCATION_CODES`(`src/phrases/schema.ts`)와 `src/data/i18n/ko.json`(`with { type: 'json' }`)에서 만든다. `api/tsconfig.json`에 `resolveJsonModule: true`를 더한다
- **Completion Criteria**:
  - [x] `npx vitest run api/organize.test.ts` 통과
  - [x] 예시 10건 모두 응답 `lines`가 픽스처 `lines`와 같음을 테스트가 확인한다(L1)
  - [x] OpenAI 요청의 user 메시지에 줄 번호 `0: `가 있고 system 메시지에 15개 코드가 모두 있음을 테스트가 확인한다
  - [x] 목록 밖 `code`가 `null`이 되고 범위 밖 `lines`가 그대로임을 테스트가 확인한다
  - [x] 메모 0자·4,001자 → 400이고 OpenAI 호출 0회, 형식 오류 2회 → 502임을 테스트가 확인한다
  - [x] `fixtures/api/organize/ex01.json`~`ex10.json` 10개가 있고 각 파일이 `OrganizeResponseSchema`를 통과함을 테스트가 확인한다
  - [x] `npm run typecheck`·`npm run lint` 통과
- **Done**: 9d2b1bb1cc948427818305a7d43d20544419e782
- **Commit**: `feat(api): 메모 정리 API와 예시 세트 정리 응답 픽스처 추가`

### [x] Story 4: `/api/translate` 번역·역번역 API
- **Type**: tdd
- **Goal**: 문장 묶음을 환자 언어로 번역(forward)하거나 한국어로 역번역(back)하고, 빠진 `id`를 실패 목록으로 돌려주는 API를 만든다(FR-07).
- **Tasks**:
  - [x] T4.1 — Add translate contract schemas in src/pipeline/translateContract.ts
    - 요청 `{ direction: "forward"|"back", lang: LangSchema, items: [{ id: 1~64자, text: 1~300자 }] }`(1~60개, `id` 중복 400), 응답 `{ items: [{ id, text }], failedIds: string[] }`, 상수 `TRANSLATE_MAX_ITEMS = 60`, `TRANSLATE_TEXT_MAX_LENGTH = 300`
  - [x] T4.2 — Author fixtures/api/translate/exNN.forward.json and exNN.back.json
    - 예시 10건의 `clean.json`에서 번역이 필요한 `free` 문장의 `translated`(forward)·`backTranslated`(back)를 처리 흐름이 쓸 `id`(`m:<순번>`·`d:<medIndex>`)로 옮긴 모델 출력 `{ items }`
  - [x] T4.3 — Write failing tests in api/translate.test.ts
    - forward·back 각각 mock 응답이 `{ items, failedIds: [] }`로 돌아온다(예시 10건)
    - **back 요청의 OpenAI 본문에 그 문장의 한국어 원문(`clean.json` `ko`)이 없다**(예시 10건 전 문장)
    - forward system 지시에 아라비아 숫자·단위 유지, 대상 언어 이름이 있다
    - 응답에서 빠진 `id` → `failedIds`, 요청에 없던 `id`는 버림, 같은 `id` 두 번이면 첫 항목만
    - 300자 초과·61개·빈 목록·잘못된 `lang`·`direction` → 400(OpenAI 호출 0회), 형식 오류 2회 → 502
  - [x] T4.4 — Implement api/translate.ts with createTranslateHandler and POST
    - 모델 출력 스키마 `{ items: [{ id, text }] }`, user 메시지는 `[{ id, text }]` JSON. 지시는 텍스트를 데이터로만 다루고 `id`를 그대로 돌려주게 한다
- **Completion Criteria**:
  - [x] `npx vitest run api/translate.test.ts` 통과
  - [x] back 요청의 OpenAI 본문에 해당 문장의 한국어 원문이 없음을 예시 10건 전 문장으로 테스트가 확인한다(L2, PRD 11장)
  - [x] 빠진 `id`가 `failedIds`에 들어가고 요청에 없던 `id`가 응답에서 빠짐을 테스트가 확인한다
  - [x] 문장 301자·61개·빈 목록 → 400이고 OpenAI 호출 0회임을 테스트가 확인한다
  - [x] `fixtures/api/translate/`에 `ex01`~`ex10`의 `.forward.json`·`.back.json` 20개가 있다
  - [x] `npm run typecheck`·`npm run lint` 통과
- **Done**: 7c17fc7ed6e29bc87d57e85185b54ae8fb1e3b84
- **Commit**: `feat(api): 번역·역번역 API와 예시 세트 번역 응답 픽스처 추가`

### [x] Story 5: 함수 시간 설정과 요청 수 제한 배포 문서
- **Type**: config
- **Goal**: 세 API 함수의 `maxDuration: 60`을 설정하고, WAF 요청 수 제한 규칙 값과 설정 순서를 `docs/deploy.md`에 적는다.
- **Tasks**:
  - [x] T5.1 — Add vercel.json with maxDuration 60 for api functions
    - `{ "functions": { "api/*.ts": { "maxDuration": 60 } } }`
  - [x] T5.2 — Write docs/deploy.md with WAF rate limit rules and env vars
    - 규칙 3개: `/api/organize`·`/api/translate`·`/api/parse-text` 각각 IP당 60초 고정 창 30회, 초과 시 429. 대시보드 설정 순서(Firewall → Rate Limit 규칙 추가 → 경로 조건 → 창·횟수 → 동작 429)
    - 서버 환경 변수 `OPENAI_API_KEY`·`OPENAI_MODEL`, 함수 시간 60초와 클라이언트 60초의 관계, 요청·응답 본문을 로그에 남기지 않는다는 운영 원칙
- **Completion Criteria**:
  - [x] `vercel.json`이 있고 `api/*.ts`의 `maxDuration`이 60이다(`node -e "console.log(require('./vercel.json').functions['api/*.ts'].maxDuration)"` 출력 `60`)
  - [x] `docs/deploy.md`에 세 경로가 모두 있고(`grep -c "/api/organize\|/api/translate\|/api/parse-text" docs/deploy.md` 3 이상) 규칙 값 `30`·`60`·`429`가 있다
  - [x] `docs/deploy.md`에 `OPENAI_API_KEY`·`OPENAI_MODEL`이 있다
  - [x] `npm run lint` 통과
- **Done**: 09491eced6ef72c0dae161f8f1892c0075b81b12
- **Commit**: `chore(api): 함수 시간 60초 설정과 요청 수 제한 배포 문서 추가`

### [x] Story 6: 브라우저 공통 AI 클라이언트 `callApi`
- **Type**: tdd
- **Goal**: 호출마다 60초 제한, HTTP 상태별 오류 분류, 응답 Zod 검증, 선택적 1회 재시도를 하는 `callApi`를 만든다(FR-19).
- **Tasks**:
  - [x] T6.1 — Write failing tests in src/pipeline/aiClient.test.ts with fake timers
    - 전역 `fetch`를 `vi.stubGlobal`로 mock, `vi.useFakeTimers()`로 60초 경과 → `AbortSignal`이 중단되고 `timeout`
    - 응답 헤더는 왔지만 본문 읽기가 60초를 넘는 경우도 `timeout`
    - 429 → `rateLimited`, 400·403·404·413 → `badRequest`, 500·502 → `aiFailed`, `fetch` 예외 → `network`, 2xx인데 JSON 아님·스키마 밖 → `aiFailed`
    - `retries: 1`: `aiFailed`·`timeout`·`network`이면 호출 2회(두 번째 호출에 새 60초 — 첫 호출 59초 뒤 실패해도 두 번째가 60초를 온전히 받음), `badRequest`·`rateLimited`이면 1회. `retries: 0`은 항상 1회
  - [x] T6.2 — Implement src/pipeline/aiClient.ts
    - `callApi<T>(path, body, schema, { retries: 0 | 1 }): Promise<CallApiResult<T>>`, `type ApiErrorKind = "badRequest" | "rateLimited" | "aiFailed" | "timeout" | "network"`, `AI_CALL_TIMEOUT_MS = 60_000`
    - 타이머가 낸 중단만 `timeout`, 그 밖의 `fetch` 예외는 `network`. 타이머는 `finally`에서 해제. 예외를 던지지 않는다
- **Completion Criteria**:
  - [x] `npx vitest run src/pipeline/aiClient.test.ts` 통과
  - [x] 가짜 타이머 60초 경과로 `timeout`이 됨을 테스트가 확인한다(본문 읽기 중 포함)
  - [x] 상태 코드 분류(429·4xx·5xx·fetch 예외·스키마 밖)를 테스트가 각각 확인한다(L3)
  - [x] `retries: 1`에서 재시도 대상 3종은 호출 2회, `badRequest`·`rateLimited`는 1회임을 테스트가 확인한다
  - [x] 재시도 호출이 새 60초를 받음을 테스트가 확인한다
  - [x] `npm run typecheck`·`npm run lint` 통과
- **Done**: 9edb618a8d8252bf3ea8e1fdaf9836d52151cdde
- **Commit**: `feat(pipeline): 60초 제한·오류 분류·재시도를 갖춘 공통 AI 클라이언트 추가`

### [x] Story 7: 처방 글자 파싱을 공통 클라이언트로 연결
- **Type**: tdd
- **Goal**: `parsePrescriptionText`가 `fetch` 직접 호출 대신 `callApi("/api/parse-text", …, { retries: 0 })`를 쓰고, 실패 `reason`에 `rateLimited`·`timeout`을 더한다.
- **Tasks**:
  - [x] T7.1 — Add failing tests for timeout and rateLimited in fromText.test.ts
    - 가짜 타이머 60초 → `{ ok: false, reason: "timeout" }`, 429 → `"rateLimited"`, 재시도 없음(호출 1회)
    - 오류 매핑 표의 `404 → aiFailed`를 `404 → badRequest`로 바꾼다(D8). 다른 기존 케이스는 그대로 둔다
  - [x] T7.2 — Replace postText and readMeds with callApi in src/prescription/fromText.ts
    - `ParseTextFailureReason = ApiErrorKind`. `callApi` 성공 뒤 `rowToMedication` 예외는 `aiFailed`
    - 개인정보 줄 지우기·요청 전 `badRequest`·`sourceText` 규칙은 바꾸지 않는다
  - [x] T7.3 — Verify existing prescription tests still pass unchanged
- **Completion Criteria**:
  - [x] `npx vitest run src/prescription fixtures/prescriptions` 통과
  - [x] 60초 초과 → `timeout`, 429 → `rateLimited`를 테스트가 확인한다(L6)
  - [x] 기존 P5 테스트(요청 본문의 개인정보 줄 제거, 성공 결과, 400·403·413 → `badRequest`, 500·502 → `aiFailed`, 스키마 밖·JSON 아님·행 변환 예외 → `aiFailed`, fetch 예외 → `network`, 요청 전 `badRequest`)가 404 한 줄(D8) 말고는 바꾸지 않은 채 통과한다
  - [x] `src/prescription/fromText.ts`에 `fetch(` 직접 호출이 없다(`grep -n "fetch(" src/prescription/fromText.ts` 0건)
  - [x] `npm run typecheck`·`npm run lint` 통과
- **Done**: 456862860b619d66d9f850c150cef9c1233bcc04
- **Commit**: `feat(prescription): 처방 글자 파싱을 공통 AI 클라이언트로 연결`
  ```
  실패 이유에 시간 초과와 요청 수 초과를 더한다. 429가 아닌 4xx는 요청 거절로
  분류되어 404도 badRequest가 된다.

  기존 처방 테스트의 404 → aiFailed 한 줄은 404 → badRequest로 바꾼다. 스펙
  §3.2(429 외 4xx는 badRequest)와 §3.5(처방 실패 이유는 공통 클라이언트 분류를
  그대로 쓴다)를 따르기 위해서다.
  ```

### [x] Story 8: 교육 코드 묶음 매핑과 문장 만들기 `build`
- **Type**: tdd
- **Goal**: 정리 결과·약 표 행·체크한 코드에서 근거 유형별 `Sentence[]`와 초기 `CheckState`를 만든다.
- **Tasks**:
  - [x] T8.1 — Write failing tests for educationSections and build
    - `educationSections`: 15개 코드 전부 매핑(어떻게 먹나·보관 → `myMeds`, 하면 안 되는 것 → `dont`, 이상하면 → `callIf`), 코드 집합이 `EDUCATION_CODES`와 같다
    - 체크한 코드 → `id "c:<code>"`, `kind: phrase`, `evidence: checked`, `ko = phraseText('ko', code)`, `translateState: notNeeded`. 목록 밖 코드는 문장을 만들지 않는다
    - 정리 결과 → `id "m:<순번>"`(0부터), `code` 있으면 `phrase`(`ko`는 코드 문장, 문장이 없으면 AI `ko`), 없으면 `free`(`aiTranslated: true`, `translateState: forwardFailed` — D9), `evidence: { type: memo, lines }`
    - 약 표 행 → 정기 약 `dose`(`fillDose('ko', med)`, 실패면 `ko: ''`), 자유 용법은 `freeText`로 `free`, `freeText`가 비었거나 공백뿐이면 문장 없음. `section: myMeds`, `id "d:<medIndex>"`
    - 모든 문장 `status: pass`, `reasons: []`, `confirmed: false`. 순서는 D9. 결과가 `CheckStateSchema`를 통과하고 입력을 바꾸지 않는다
  - [x] T8.2 — Implement src/pipeline/educationSections.ts and src/pipeline/build.ts
    - `buildState(input: BookletInput, organized: OrganizeResponse): CheckState`(`removed: []`, `results: []`)
- **Completion Criteria**:
  - [x] `npx vitest run src/pipeline/build.test.ts src/pipeline/educationSections.test.ts` 통과
  - [x] 예시 10건의 정리 픽스처로 만든 상태에서 `m:` 문장의 `evidence.lines`가 픽스처 `lines`와 같음을 테스트가 확인한다(L1)
  - [x] 근거 유형 3종의 `id`·`kind`·`section`·`translateState`·`aiTranslated`를 테스트가 각각 확인한다
  - [x] 빈 `freeText` 자유 용법 약은 문장을 만들지 않음을 테스트가 확인한다
  - [x] 입력 객체를 바꾸지 않음(`structuredClone` 비교)을 테스트가 확인한다
  - [x] `npm run typecheck`·`npm run lint` 통과
- **Done**: f36b9b22a702e2d9c06fbaaf3560378fbf6fe5ec
- **Commit**: `feat(pipeline): 정리 결과·약 표·체크 코드로 문장을 만드는 build 추가`

### [x] Story 9: 번역 묶음 실행기와 처리 흐름 API 어댑터
- **Type**: tdd
- **Goal**: 문장을 10개씩 묶어 동시에 최대 3개 묶음으로 forward → back을 실행하고, 문장별 결과를 등장 순서로 돌려주는 실행기와 `callApi` 어댑터를 만든다.
- **Tasks**:
  - [x] T9.1 — Write failing tests for translateBatches in src/pipeline/translateBatch.test.ts
    - 25개 문장 → 묶음 3개(10·10·5), 동시 실행 최대 3(지연 Promise로 측정), 31개면 4번째 묶음은 앞 묶음이 끝난 뒤 시작
    - 묶음 호출 실패 → 그 묶음 문장 전부 실패(+ 오류 `kind`), `failedIds` → 그 문장만 실패, 다른 묶음은 정상
    - 결과는 완료 순서와 관계없이 입력 순서
    - 묶음 하나가 끝날 때마다 완료 문장 수 콜백
  - [x] T9.2 — Implement src/pipeline/translateBatch.ts
    - `translateBatches(items, { direction, lang, api, onBatchDone }): Promise<Map<id, { ok: true; text } | { ok: false; error: ApiErrorKind }>>`, 상수 `TRANSLATE_BATCH_SIZE = 10`, `TRANSLATE_CONCURRENCY = 3`
  - [x] T9.3 — Implement src/pipeline/api.ts as the default PipelineApi
    - `interface PipelineApi { organize(memo); translate(request) }`, `defaultPipelineApi`는 `callApi('/api/organize', …, { retries: 0 })`·`callApi('/api/translate', …, { retries: 1 })`. 어댑터 테스트는 전역 `fetch` mock으로 경로·`retries`를 확인한다
- **Completion Criteria**:
  - [x] `npx vitest run src/pipeline/translateBatch.test.ts src/pipeline/api.test.ts` 통과
  - [x] 묶음 크기 10·동시 최대 3을 테스트가 확인한다
  - [x] 묶음 실패·`failedIds`가 해당 문장만 실패시킴을 테스트가 확인한다
  - [x] organize는 재시도 0회(5xx에 호출 1회), translate는 재시도 1회(5xx에 호출 2회)임을 테스트가 확인한다
  - [x] `npm run typecheck`·`npm run lint` 통과
- **Done**: 4e6a5bb3457aa1c17a0aa2558d4b066bf891d7b5
- **Commit**: `feat(pipeline): 10문장 묶음·동시 3개 번역 실행기와 API 어댑터 추가`

### [x] Story 10: 처리 흐름 `runPipeline`
- **Type**: tdd
- **Goal**: 정리 → 문장 만들기 → 단계 A → 번역 → 역번역 → 단계 B를 거쳐 확인 화면 상태를 돌려주는 `runPipeline`을 만든다.
- **Tasks**:
  - [x] T10.1 — Write failing tests in src/pipeline/run.test.ts
    - 예시 10건: mock `api`가 `fixtures/api/organize/exNN.json`·`translate/exNN.{forward,back}.json`을 돌려주면 `{ ok: true, state }`이고 `CheckStateSchema` 통과, 번역 대상 `free` 문장이 모두 `translateState: ok`이며 번역·역번역이 픽스처와 같고, `results`·문장 `status`에 빨강이 없다
    - 정리 실패·60초 초과(`timeout`) → `{ ok: false, error }`이고 번역 호출 0회, 입력 객체가 그대로다
    - `ko`가 301자인 `free` 문장은 번역 요청에 없고 `forwardFailed`, 번역 대상 0개면 번역 호출 0회
    - forward 묶음 실패 → 그 묶음 문장 `forwardFailed`, back 실패 → `backFailed`(`translated` 유지), 다른 문장은 `ok`
    - **back 요청 `items`가 `{ id, text }`만 담고 `text`가 그 문장의 `translated`이며 어느 `ko`와도 같지 않다**
    - 모든 `free` 문장에 단계 B 결과가 있다(`forwardFailed` → Y5 `translated`, `backFailed` → Y5 `backTranslated`)
    - `onProgress` 호출 순서 `organize → check → translate… → back… → done`, `translate`·`back`의 `done`이 0에서 `total`까지 늘어난다
    - 같은 입력·같은 응답(묶음 완료 순서를 뒤섞어도)이면 `state`가 같다
  - [x] T10.2 — Implement src/pipeline/run.ts
    - `runPipeline(input, { api = defaultPipelineApi, onProgress }): Promise<{ ok: true; state: CheckState } | { ok: false; error: { kind: ApiErrorKind } }>`
    - 번역 대상: `checkStageA` 뒤 `state.sentences` 중 `kind: free`이고 `ko`가 1~300자. forward 성공 문장만 back. 단계 B는 `free` 문장마다 문장 순서로 `checkStageB`
  - [x] T10.3 — Add src/pipeline/index.ts exporting the public pipeline API
    - `runPipeline`, `callApi`, `ApiErrorKind`, `PipelineApi`, `defaultPipelineApi`, 계약 스키마
- **Completion Criteria**:
  - [x] `npx vitest run src/pipeline/run.test.ts` 통과
  - [x] 예시 10건이 `CheckStateSchema`를 통과하는 확인 화면 상태가 되고 빨강 0임을 테스트가 확인한다(L4)
  - [x] 정리 실패·시간 초과에서 `{ ok: false, error }`, 번역 호출 0회, 입력 불변을 테스트가 확인한다
  - [x] back 요청에 한국어 원문이 없음을 테스트가 확인한다(FR-07 클라이언트 쪽)
  - [x] `forwardFailed`·`backFailed` 문장만 실패하고 다른 문장은 `ok`임을 테스트가 확인한다
  - [x] `onProgress`의 단계 순서와 완료 문장 수를 테스트가 확인한다
  - [x] 같은 입력·응답이면 같은 `state`(문장 `id`·순서)임을 테스트가 확인한다
  - [x] `npm run typecheck`·`npm run lint` 통과
- **Done**: 73c595641e6ffc880a43af8742720a41cb245ac7
- **Commit**: `feat(pipeline): 정리·번역·검사를 잇는 runPipeline 추가`

### [x] Story 11: 문장 하나 다시 처리 `retrySentence`
- **Type**: tdd
- **Goal**: 실패했거나 [고치기]로 바뀐 `free` 문장 하나만 번역·역번역·단계 B를 다시 하는 `retrySentence`를 만든다.
- **Tasks**:
  - [x] T11.1 — Write failing tests in src/pipeline/retry.test.ts
    - `phrase`·`dose`·없는 `id` → 입력 `state` 그대로, API 호출 0회
    - `backFailed` + `translated` 있음 → back만 1회 요청(`text`는 `translated`), 성공하면 `ok`
    - `forwardFailed`, `recheck`로 `ko`가 바뀐 문장 → `translated`·`backTranslated`를 비우고 forward → back
    - forward 실패 → `forwardFailed`(번역 필드 없음) + `error`, back 실패 → `backFailed`(`translated` 유지) + `error`, `failedIds` 실패 → `error.kind: aiFailed`(D10)
    - 301자·빈 `ko` → 호출 0회, `forwardFailed`, `error` 없음
    - 각 호출이 `retries: 1`인지(기본 어댑터 사용 시 5xx에 2회)
    - 마지막에 `checkStageB` 실행: 단계 A 사유는 남고 단계 B 사유만 바뀐다. 그 문장 `confirmed: false`
    - 다른 문장의 `translated`·`backTranslated`·`results`는 그대로(깊은 비교). 예외를 던지지 않는다
  - [x] T11.2 — Implement src/pipeline/retry.ts and export it from index.ts
    - `retrySentence(state, id, { api = defaultPipelineApi }): Promise<{ state: CheckState; error?: { kind: ApiErrorKind } }>`. 번역 호출은 `translateBatches`(Story 9)를 항목 1개로 재사용한다
- **Completion Criteria**:
  - [x] `npx vitest run src/pipeline` 통과
  - [x] 그 문장 하나만 바뀌고 다른 문장의 `translated`·`backTranslated`·`results`가 그대로임을 테스트가 확인한다(L5)
  - [x] 성공하면 `translateState: ok`이고 `confirmed: false`임을 테스트가 확인한다
  - [x] `backFailed`는 back만, 그 밖은 forward → back을 실행함을 호출 기록으로 테스트가 확인한다
  - [x] 실패 시 `error.kind`가 마지막 호출의 오류이고 예외가 없음을 테스트가 확인한다
  - [x] `npm test`(전체 + 커버리지 80%) 통과
  - [x] `npm run typecheck`·`npm run lint`·`npm run build` 통과
- **Done**: 0ffae2d170e761c968151a9cb1d9fb8c332c7dfe
- **Commit**: `feat(pipeline): 실패·수정 문장 하나만 다시 번역하는 retrySentence 추가`

## Risks

| 위험 | 영향 | 대응 |
|------|------|------|
| Structured Outputs strict가 받지 않는 JSON Schema 키워드(`maxLength` 등)·`optional` 필드 | 실제 배포에서 OpenAI 400 → 모든 호출 502 | D2·D3: `toStrictJsonSchema`가 키워드를 지우고 `optional`이면 테스트에서 예외. mock 테스트로는 실제 API의 거절 키워드 목록을 확인할 수 없으므로 첫 배포 때 예시 1건을 수동 호출해 확인한다(스펙 §6 Q-1 수동 확인과 함께) |
| 메모 줄 번호 기준(0부터, D1)이 확인 화면(#5)의 표시 번호와 다를 수 있음 | 화면에서 근거 줄이 한 줄 어긋나 보임 | 데이터는 검사 엔진과 같은 0부터 인덱스로 고정한다. 사람에게 1부터 보여 줄지는 화면 토픽이 표시 단계에서 정한다 |
| 처방 P5 테스트 `404 → aiFailed` 변경(D8) | L6 "그대로 통과"와 문자 그대로는 다름 | 스펙 §3.2·§3.5의 분류 규칙을 따른 결과로, Story 7 커밋 본문과 참조 문서 갱신 때 기록한다 |
| parse-text 서버 20초 제한 제거(D5) | 업스트림이 멈추면 함수가 60초까지 돈다 | `maxDuration: 60`(Story 5)과 클라이언트 60초가 함께 묶는다. 참조 문서 `docs/specs/medi-clear-prescription.md`의 "20초" 서술은 문서 갱신 단계에서 고친다 |
| `api/` 안의 `*.test.ts`가 Vercel 함수로 배포될 수 있음 | 배포 산출물에 테스트 파일 포함 | 기존 `api/parse-text.test.ts`부터 있던 구조라 이 토픽에서 바꾸지 않는다. `vercel.json` 패턴은 함수 시간만 정한다 |
| `api/`에서 `ko.json`을 import attribute로 읽음 | Vercel 번들·`tsc` 설정에 따라 빌드 실패 가능 | Story 3에서 `resolveJsonModule`을 켜고 `npm run typecheck`·`npm run build`로 확인한다. 실패하면 교육 문장을 `src/pipeline/organizeContract.ts`가 아닌 서버 쪽 상수로 옮기지 말고(데이터 이중화 금지) JSON 읽기 방식만 바꾼다 |
| mock 픽스처는 실제 AI 품질을 보증하지 않음 | 실제 응답의 거짓 빨강·번역 품질은 미검증 | 스펙 §3.4·§6 Q-1~Q-3대로 예시 세트 수동 확인. 묶음 10·동시 3은 상수로 두어 조정 가능 |
