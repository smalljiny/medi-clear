# 실사용 e2e 기록 — 2026-12-10

mock 없이 실제 OpenAI API로 `e2e/real/real.spec.ts`를 브라우저 창을 띄워(headed, slowMo 250ms) 돌린 기록이다. 모델 출력은 실행마다 달라, 같은 입력이라도 다시 돌리면 결과가 바뀔 수 있다.

- 코드: develop `a5e4afa`(v0.9.0)
- 모델: `gpt-4.1-mini`
- 입력: 예시 세트 ex01~ex04의 메모와 처방 글자(가명 데이터), 병동 전화 `02-1234-5678`

| 언어 | 예시 | 판정(확인 전) | 결과 | 영상 | 보고서 |
|---|---|---|---|---|---|
| en | ex01 | 빨강 0 · 노랑 5 | 질문 번역까지 끝남 | `en.webm` | `en.report.json` |
| zh | ex02 | 빨강 1 · 노랑 2 | 출력 잠김(금지 표현 반전 오탐, #19) | `zh.webm` | `zh.report.json` |
| vi | ex03 | 빨강 1 · 노랑 3 | 출력 잠김(숫자 구간 대응 오탐, #20) | `vi.webm` | `vi.report.json` |
| th | ex04 | 빨강 0 · 노랑 6 | 질문 번역까지 끝남 | `th.webm` | `th.report.json` |

- 영상은 의료진 화면만 담는다. 테스트가 따로 여는 360px 환자 화면은 녹화되지 않는다.
- 보고서에는 확인 화면의 문장·약 표 줄, 빨강·노랑 이유, 출력 잠금 조건, 환자 화면 다시 보기 글, 질문 번역 결과, `/api/*` 응답 상태와 시간이 들어 있다.
- 같은 날 앞선 실행(headless, 2회)에서는 zh·vi·th가 잠겼다. th의 빨강은 역번역 문장 나눔 오탐(#21)이었다.

## 다시 돌리기

```bash
# .env에 OPENAI_API_KEY·OPENAI_MODEL을 둔다(호출마다 비용이 든다)
npm run test:e2e:real               # 5175에 실제 API 서버를 띄워 실행
npm run test:e2e:real -- --headed   # 브라우저 창을 띄워 실행
```

결과 보고서와 영상은 `test-results/` 아래 테스트별 폴더에 생긴다.
