# 배포 안내

MediClear는 Vercel에 정적 웹 앱과 서버리스 함수(`api/`)로 배포한다. 이 문서는 코드로 정할 수 없는 배포 설정(환경 변수, 요청 수 제한 규칙)과 함수 시간 설정의 이유를 적는다.

## 서버리스 함수

| 경로 | 파일 | 하는 일 |
|------|------|---------|
| `/api/organize` | `api/organize.ts` | 퇴원 교육 메모를 항목별 쉬운 한국어 문장으로 정리 |
| `/api/translate` | `api/translate.ts` | 문장 묶음 번역(forward)·역번역(back) |
| `/api/parse-text` | `api/parse-text.ts` | 처방 글자를 약 표 행으로 변환 |
| `/api/question` | `api/question.ts` | 환자가 쓴 질문을 한국어로 옮기기만 함(답·조언 없음) |

`api/_lib/`처럼 밑줄로 시작하는 디렉터리의 파일은 함수가 되지 않는다(공통 모듈).

## 환경 변수

Vercel 프로젝트 → Settings → Environment Variables에 서버 환경 변수로 넣는다. 브라우저 번들에 들어가는 `VITE_` 접두어를 붙이지 않는다.

| 이름 | 값 | 없을 때 |
|------|----|---------|
| `OPENAI_API_KEY` | OpenAI API 키 | 네 API 모두 500과 일반 문구 |
| `OPENAI_MODEL` | Structured Outputs(strict)를 지원하는 OpenAI 모델 이름 | 네 API 모두 500과 일반 문구 |

키를 바꾼 뒤에는 다시 배포해야 함수에 반영된다.

## 함수 시간 (`maxDuration: 60`)

`vercel.json`이 `api/*.ts` 함수의 최대 실행 시간을 60초로 정한다.

```json
{ "functions": { "api/*.ts": { "maxDuration": 60 } } }
```

- 브라우저 공통 클라이언트(`callApi`)는 호출마다 60초가 지나면 요청을 끊고 `timeout`으로 처리한다(다시 시도는 새 60초).
- 함수 시간을 클라이언트 제한과 같은 60초로 두어, 브라우저가 이미 포기한 호출이 서버에서 60초를 넘겨 돌지 않게 한다. 함수가 끝나도 이미 보낸 OpenAI 요청의 과금은 취소되지 않으며, 클라이언트가 다시 시도하면 이전 함수가 끝나기 전에 새 함수가 겹쳐 돌 수 있다.
- 서버 공통 호출 모듈은 따로 시간 제한을 두지 않는다. 형식 오류 1회 재요청을 포함한 전체 시간이 이 60초 안에 묶인다. 60초를 넘기면 Vercel이 함수를 끝내고 504(`FUNCTION_INVOCATION_TIMEOUT`)를 돌려주며, 클라이언트는 이를 `timeout`(자기 60초가 먼저 지난 경우) 또는 `aiFailed`(504를 받은 경우)로 본다.

## 요청 수 제한 (Vercel WAF Rate Limit)

공개 엔드포인트의 남용과 OpenAI 비용 폭증을 막으려고 네 경로에 IP 기준 요청 수 제한을 건다. 대시보드에서 설정하는 규칙이라 코드에는 없다.

### 규칙 값

| 규칙 이름 | 경로 조건 | 기준 | 창 | 허용 횟수 | 초과 시 동작 |
|-----------|-----------|------|----|-----------|--------------|
| `rate-limit-organize` | Request Path equals `/api/organize` | IP | 60초 고정 창(Fixed Window) | 30회 | 429 |
| `rate-limit-translate` | Request Path equals `/api/translate` | IP | 60초 고정 창(Fixed Window) | 30회 | 429 |
| `rate-limit-parse-text` | Request Path equals `/api/parse-text` | IP | 60초 고정 창(Fixed Window) | 30회 | 429 |
| `rate-limit-question` | Request Path equals `/api/question` | IP | 60초 고정 창(Fixed Window) | 10회 | 429 |

네 경로는 각각 따로 센다. 한 경로의 한도를 다 써도 다른 경로는 영향을 받지 않는다.

### 설정 순서

규칙이 4개 필요하다. 설정 전에 프로젝트 요금제의 WAF 사용자 규칙 수·Rate Limit 한도를 Vercel 문서(Firewall → Rate Limiting → Limits)에서 확인한다. 규칙 4개를 만들 수 없으면 여러 경로를 한 규칙으로 묶지 않는다(IP 기준 한도를 여러 경로가 같이 쓰게 되어 "경로마다 따로 센 한도"가 깨진다).

규칙마다 아래 순서를 반복한다. 메뉴 이름은 대시보드 개편에 따라 조금 다를 수 있다.

1. Vercel 대시보드에서 프로젝트를 열고 **Firewall** 탭으로 간다.
2. **Configure** → **New Rule**로 새 규칙을 만들고 위 표의 규칙 이름을 넣는다.
3. 조건(If)에 **Request Path** · **Equals** · 해당 경로(예 `/api/organize`)를 넣는다.
4. 동작(Then)으로 **Rate Limit**을 고르고 알고리즘 **Fixed Window**, 창 **60s**, 한도(위 표의 허용 횟수: `/api/question`은 **10**, 나머지는 **30**), 기준 키 **IP**를 넣는다.
5. 한도를 넘었을 때의 동작이 **Too Many Requests (429)**인지 확인한다(기본값이며, Log·Deny·Challenge로 바꾸지 않는다).
6. **Save Rule** → **Review Changes** → **Publish** 순서로 적용한다.
7. 배포 후 끝에 슬래시를 붙인 경로(예 `/api/organize/`)가 함수에 닿는지 확인한다. 닿으면 조건을 정규식 `^/api/organize/?$`처럼 바꿔 우회를 막는다.

### 클라이언트 동작

브라우저 공통 클라이언트는 HTTP 429를 `rateLimited`로 분류하고 자동으로 다시 시도하지 않는다.

## 운영 원칙

- 요청 본문(메모·처방 글자·번역 문장·환자 질문)과 모델 응답 본문을 로그에 남기거나 저장하지 않는다. 함수 코드에 `console.*` 호출을 두지 않는다.
- 오류 응답에는 일반 문구만 담고 업스트림 오류 내용·키를 담지 않는다.
- 서버 측 요청 보호(같은 출처 검사 403, 본문 바이트 상한 413, JSON·스키마 검증 400)는 함수 코드가 맡고, 요청 수 제한은 WAF가 맡는다.
