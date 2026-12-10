# 구현에 사용한 문서

MVP(v0.9.0) 구현에 실제로 쓴 최종 스펙과 구현 계획의 사본이다. 원본은 작업 기록(`docs/_local/`, git 추적 안 함)에 있다. 구현 결과를 설명하는 참조 문서는 `docs/specs/`에 있다.

| 토픽 | 이슈 | 다룬 범위 | 문서 |
|---|---|---|---|
| `medi-clear` | — | 전체 스펙(6개 토픽으로 분할하기 전) | `medi-clear/spec.md` |
| `medi-clear-foundation` | #1 | 도메인 타입, 정적 데이터, 디자인 토큰, 가명 예시 세트 | `spec.md`, `implementation-plan.md` |
| `medi-clear-prescription` | #3 | KR Core·처방전 PDF 입력 | `spec.md`, `implementation-plan.md` |
| `medi-clear-check-engine` | #2 | 검사 엔진(빨강·노랑 판정, 출력 잠금) | `spec.md`, `implementation-plan.md` |
| `medi-clear-pipeline` | #4 | 정리·번역 API와 처리 흐름 | `spec.md`, `implementation-plan.md` |
| `medi-clear-staff-ui` | #5 | 의료진 입력·확인·출력 화면 | `spec.md`, `implementation-plan.md` |
| `medi-clear-output-patient` | #6 | A4 책자·QR·환자 화면 | `spec.md`, `implementation-plan.md` |

PRD와 달라지거나 구체화한 결정은 `docs/MediClear_PRD_결정_변경표.md`에 있다.
