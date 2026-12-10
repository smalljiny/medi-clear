# MediClear

의료진이 한국어로 적은 퇴원 교육 메모를 외국인 환자 언어(영어·중국어·베트남어·태국어)의 안내책자로 만드는 웹 앱이다. 의료진은 한국어 역번역으로 내용을 확인한 뒤 A4 인쇄 책자와 QR로 건네고, 환자는 QR로 휴대폰에서 책자를 다시 본다.

## 흐름

```
의료진 화면 (/)                                          환자 화면 (/p/)
입력 A ──▶ 처리 ──▶ 확인 B ──▶ 출력 C ──(QR)──▶ 홈·다시 보기·약 시간표·다음 진료·질문 만들기
 메모·언어·처방    정리·번역   역번역 확인   A4 책자 인쇄
```

- **입력 A**: 퇴원 교육 메모, 환자 언어, 교육 항목 체크, 처방(KR Core 파일·처방전 PDF·붙여 넣은 글자), 책자 정보
- **처리**: 메모를 항목별 쉬운 한국어 문장으로 정리하고(`/api/organize`), 환자 언어로 번역한 뒤 다시 한국어로 역번역한다(`/api/translate`)
- **확인 B**: 문장마다 원문·역번역을 대조해 확인하거나 고치거나 뺀다. 확인을 마치지 않은 줄이 있으면 출력이 잠긴다
- **출력 C**: A4 책자 인쇄와 QR. QR 주소에 책자 내용이 압축돼 들어가며 서버에 저장하지 않는다
- **환자 화면**: QR로 연 책자는 오프라인에서도 다시 열린다. 질문 만들기는 환자가 쓴 질문을 한국어로 옮기기만 한다(`/api/question`, 답·조언 없음)

## 기술 스택

- React 19 + TypeScript, Vite (다중 페이지: `index.html`, `p/index.html`)
- Vercel 서버리스 함수(`api/*.ts`) + OpenAI API(Structured Outputs)
- 정적 JSON 데이터(`src/data/`) + localStorage
- Vitest + Testing Library, Playwright + axe
- Biome

## 시작하기

Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`이 필요하다.

```bash
npm install
npm run dev          # http://localhost:5173 (의료진 화면), /p/ (환자 화면)
```

`npm run dev`(Vite)는 화면만 띄우고 `api/` 함수는 실행하지 않는다. 메모 정리·번역까지 실제로 돌리려면 아래 환경 변수를 `.env`에 두고 함수와 함께 띄운다.

```bash
npx vite --config vite.local-api.config.ts --port 5175   # 로컬: api/*.ts를 개발 서버에서 직접 실행
npx vercel dev                                         # 또는 Vercel CLI
```

| 환경 변수        | 값                                              |
| ---------------- | ----------------------------------------------- |
| `OPENAI_API_KEY` | OpenAI API 키                                   |
| `OPENAI_MODEL`   | Structured Outputs(strict)를 지원하는 모델 이름 |

`VITE_` 접두어를 붙이지 않는다(브라우저 번들에 들어가면 안 된다). `.env`는 커밋하지 않는다.

## 스크립트

| 명령                       | 하는 일                                        |
| -------------------------- | ---------------------------------------------- |
| `npm run dev`              | 개발 서버                                      |
| `npm run build`            | 타입 검사 + 프로덕션 빌드(`dist/`)             |
| `npm run typecheck`        | 타입 검사                                      |
| `npm run lint`             | Biome 검사                                     |
| `npm run test`             | Vitest 단위·컴포넌트 테스트와 커버리지         |
| `npm run test:e2e`         | Playwright e2e(개발 서버 5173, API는 mock)     |
| `npm run test:e2e:preview` | 프로덕션 빌드(4173)에서 환자 화면 오프라인 e2e |
| `npm run test:e2e:real`    | 실제 OpenAI API로 실사용 e2e(5175, 비용 발생)  |
| `npm run check:dist`       | 빌드 산출물 검사                               |
| `npm run tokens:css`       | 디자인 토큰 CSS 생성                           |

e2e를 처음 돌릴 때는 `npx playwright install chromium`이 필요하다. 실사용 e2e 기록(영상·보고서)은 `docs/test-runs/`에 있다.

## 디렉터리

| 경로                        | 내용                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `src/app/`                  | 의료진 화면: 입력 A, 처리, 확인 B, 화면 전환 상태                                            |
| `src/output/`               | 출력 화면 C                                                                                  |
| `src/booklet/`              | 책자 페이로드·QR 압축·책자 뷰·A4 인쇄 컴포넌트                                               |
| `src/patient/`              | 환자 화면(QR 진입점, 메뉴, 오프라인)                                                         |
| `src/pipeline/`             | 정리·번역 처리 흐름과 API 계약                                                               |
| `src/check/`                | 확인 상태와 출력 잠금 판정                                                                   |
| `src/prescription/`         | KR Core·처방전 PDF·처방 글자 읽기                                                            |
| `src/phrases/`, `src/data/` | 고정 문구 카탈로그(5개 언어)와 정적 데이터                                                   |
| `api/`                      | 서버리스 함수(`organize`, `translate`, `parse-text`, `question`)                             |
| `e2e/`                      | Playwright e2e(`staff/`, `booklet/`, `patient/`, `preview/`, `flow/`, `scenarios/`, `real/`) |
| `fixtures/`                 | 예시 메모·처방·API 응답 픽스처                                                               |

## 문서

| 문서                                | 내용                                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------------------- |
| `docs/MediClear_PRD_제출.md`        | 제품 요구사항과 기능 명세(PRD·SPEC)                                                          |
| `docs/MediClear_PRD_결정_변경표.md` | 구현하며 PRD와 달라지거나 구체화한 결정 기록                                                 |
| `docs/specs/`                       | 모듈별 참조 문서(foundation, prescription, check-engine, pipeline, staff-ui, output-patient) |
| `docs/design/DESIGN.md`             | 디자인 시스템                                                                                |
| `docs/test-runs/`                   | 실사용 e2e 기록(영상·보고서)                                                                 |
| `docs/deploy.md`                    | 배포 설정(환경 변수, 함수 시간, 요청 수 제한)                                                |

## 배포

Vercel에 정적 앱과 `api/` 함수로 배포한다. 환경 변수와 WAF 요청 수 제한 규칙은 대시보드에서 설정한다. 자세한 내용은 `docs/deploy.md`를 본다.

## 개인정보

- 환자 정보는 서버에 저장하지 않는다. 책자 내용은 QR 주소와 환자 기기의 localStorage에만 있다.
- 함수는 요청·응답 본문을 로그에 남기지 않는다.
