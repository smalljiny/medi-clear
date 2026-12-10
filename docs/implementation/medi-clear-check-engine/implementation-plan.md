# Implementation Plan: medi-clear-check-engine

## Overview
PRD FR-08 자동 검사 엔진을 순수 함수 모듈 `src/check/`로 만든다. 판정 유틸리티(숫자 추출·정규화, 구절 나누기·짝짓기, 금지 표지)를 먼저 만들고, 그 위에 단계 A(문장 R1·R2m·R3m·Y7, 약 표 행 R4·Y1~Y4·Y6), 단계 B(R2t·R2b·R3b·Y5·Y7), 다시 검사(`recheck`), 출력 잠금(`computeLock`)을 차례로 올린다. 마지막으로 가명 예시 10건으로 원본 상태 파일(`clean.json`)과 오류 주입 판(`injected/*.json`)을 만들어 "주입 오류 100% 빨강, 원본 빨강 0"(PRD 7·11장, 변경표 A-13)을 테스트로 고정한다. 모든 판정은 AI·네트워크·시간에 의존하지 않고, 함수는 입력을 바꾸지 않고 새 `state`를 돌려준다. 처방 토픽(medi-clear-prescription)과 병렬로 구현하므로 변경은 `src/check/`, 새 데이터 파일 `src/data/negation.ko.json`, `fixtures/examples/` 아래 새 파일로 한정한다.

## Spec Reference
> Based on: `docs/_local/active/medi-clear-check-engine/spec.md`
> 리뷰 결정: `docs/_local/active/medi-clear-check-engine/spec-decisions.md` (R1-1 같은 검수 문장 합치기·체크 해제의 state 처리, R1-2 약 표 행 확인 상태 위치 — 둘 다 spec §3.1에 반영됨)
> 의존성 분석: 생략됨(main checkout에 node_modules 없음). 아래 "현재 코드 확인" 절은 파일을 직접 읽어 확인한 결과다.

## Implementation Notes

### 현재 코드 확인 (foundation, develop 병합본)
- `src/domain`에는 spec §3.8의 계약 보완 4개가 이미 있다: `Medication.slotsDefaulted?`·`Medication.confirmed`, `BookletCheck.missingTemplates`, `RuleId`의 `"EXC"`(그리고 `"DATA"`). **`src/domain`은 고치지 않는다.**
- `src/phrases/index.ts` 공개 API: `loadPhrases(): LoadPhrasesResult`(`{ok:true,data:PhraseData} | {ok:false,errors:PhraseDataIssue[]}`), `phraseText(lang: Lang5, code)`, `fillDose(lang, med): FillDoseResult`, `lookupIngredient(med): IngredientLookupResult`. 타입 `PhraseData`·`LoadPhrasesResult`·`PhraseDataIssue`도 내보낸다. `LanguageFile` 타입은 index에서 직접 내보내지 않으므로 `PhraseData['languages'][Lang5]`로 참조한다. **`src/phrases`는 고치지 않는다.**
- `Evidence.lines`는 0 이상 정수이고 "1부터 셀지는 호출자가 정한다"(`IndexSchema`). 이 엔진은 **0부터 센 `input.memo.split('\n')`의 인덱스**로 정한다(아래 계약 차이 G2).
- 예시 세트: `fixtures/examples/ex01`~`ex10`에 `memo.txt`·`meds.json`(모두 `source: "text"`, `sourceText` 없음)과 `index.json`. `fixtures/phrases/unknown-product.json`(사전에 없는 성분 2건). Vitest `dom` 프로젝트가 `fixtures/**/*.test.ts`를 포함하고, 커버리지 대상은 `src/**`다.

### 계약 차이·구현 결정 (spec 계약을 따르되 빈 곳을 메운다)
| ID | 내용 | 결정 |
|----|------|------|
| G1 | `Status`의 `phrase` 등급을 언제 쓰는지 spec에 없다 | 위반이 없는 `kind: "phrase" \| "dose"` 문장(검수 문장, PRD 9장 "통과·검수 문장·노랑·빨강")은 `phrase`, 그 밖(위반 없는 `free` 문장·약 표 행)은 `pass` |
| G2 | 메모 줄 번호 기준 | `input.memo.split('\n')`의 0부터 센 인덱스. 범위 밖 인덱스, 빈 `lines`, 공백만 있는 줄은 R1. #4(organize 응답 매핑)·#5(줄 번호 표시)가 이 기준을 따라야 한다 |
| G3 | 검수 문장의 "최종 한국어" 출처 | `kind === "phrase"`이고 `code`가 있으면 `phraseText('ko', code)`, 없으면(또는 undefined면) `sentence.ko` |
| G4 | `results`의 범위 | 반환값 `results`는 이번 호출이 다시 계산한 `CheckResult`만 담는다(`checkStageA`는 전체). `state.results`는 항상 전체 목록이며 같은 대상의 이전 결과를 교체한다. 문장의 `status`·`reasons` 필드도 같은 값으로 맞춘다 |
| G5 | 단계 B 사유 구분 | 단계 B가 더하는 `Reason`은 `field: "translated" \| "backTranslated"`를 단다. `checkStageB`를 다시 부르면 이 두 `field`의 이전 사유만 지우고 새로 더한다 → 단계 A 사유(빨강 포함)는 구조적으로 보존된다 |
| G6 | `recheck`가 `free` 문장을 고쳤을 때 번역 상태 | 번역은 #4가 다시 요청하므로 `translated`·`backTranslated`를 지우고 `translateState: "forwardFailed"`, 단계 B 사유 대신 Y5("번역 없음 — 다시 번역 필요", `field: "translated"`)를 둔다. 확인 버튼이 잠기고 #4의 단계 B 재호출로 풀린다. #4·#5에 알려야 할 계약이다 |
| G7 | `DATA` 사유의 등급과 `red` 잠금 이유 | `DATA`는 상태 계산에서 빨강으로 센다(spec "빨강과 같은 표시"). 단 `lockReasons`의 `red`는 R 규칙(R1·R2m·R2t·R2b·R3m·R3b·R4) 사유가 있을 때만 넣는다 → `missingTemplate`이 단독으로 잠그는 C4 조건을 지킨다 |
| G8 | 문장 틀 완비 데이터 주입 | `computeLock(state, phrases = loadPhrases())`로 `LoadPhrasesResult`를 두 번째 인자로 받는다(기본값은 번들 데이터). 테스트는 깨진 결과를 주입한다. 공개 시그니처 `computeLock(state)`는 그대로 쓸 수 있다 |
| G9 | `missingTemplates`에 넣는 범위 | 책자 단위(문장·행에 속하지 않음): `loadPhrases()`가 `ok:false`일 때 `lang`이 선택 언어·`ko`·`ingredients`인 오류의 `<lang>:<path>`. 다른 언어만 깨진 경우는 이 책자를 잠그지 않는다(spec §3.6 "선택 언어"). 문장·행 단위: 쓰인 교육 코드(`education.<code>`, 선택 언어·ko), 약 행의 `units.<unitCode>`·`slots.<slot>`·`meals.<mealCode>`가 없으면 그 대상에 `DATA` 사유. foundation 주석("ok:false면 조회하지 않고 차단")보다 spec §3.6을 따른다 |
| G10 | 한자 숫자 오검출 | 중국어 번역문의 `一起`·`一下` 같은 낱말을 숫자로 세지 않도록, 한자 숫자 연속은 바로 뒤에 수량 단위 글자(`次·片·粒·天·日·周·个·小时·毫克·克·毫升·度·点·分·岁·包·滴·月·号`)가 올 때만 숫자로 센다. 실제 숫자를 놓쳐도 한국어 쪽 값이 남아 R2t 빨강이 되므로 놓침 방향 오류는 없다 |
| G11 | 금지 표지 목록 | spec 목록(«X»·«✕»·«금지»·«말기»·«하지 마»·«안 됨»·«안 됩니다»·«마세요»·«피하»)에 연결형·활용형 «말고»·«하지 말»·«피할»·«피해»·«지 마십시오»·«삼가»를 더한다(spec R3b 예 «샤워하지 말고»를 판정하려면 필요). 예외 패턴: «잊지 마/말»·«걱정하지 마/말»·«걱정 마»·«놀라지 마/말»·«빼먹지 마/말»·«빼먹지 않도록», 피하(皮下) «피하에»·«피하로»·«피하 주사»·«피하 지방»·«피하 조직». 비교는 띄어쓰기를 무시한다. 남은 오검출 위험: «피해가 없습니다»·«말기 암»(S11 원본 점검에서 확인) |
| G12 | `recheck` 세부 | `{kind:"remove"}`·`{kind:"restore"}`는 결과·확인 상태를 바꾸지 않는다(spec 표 "—"). 뺀 문장은 `sentences`에 남고 `removed`로만 제외된다. `memoLine.line`이 `0..lines.length` 밖이면 상태를 바꾸지 않고 `results: []`. 약 행 `fields`에 `slots`가 있으면 `slotsDefaulted: false`, `productName`이 바뀌면 `ingredientCode`를 지운다(새 이름으로 성분을 다시 찾도록) |
| G13 | `sourceText`가 없는 `pdf`·`text` 행 | R4를 할 수 없으므로 노랑 EXC("원문 없음 — R4 검사 못 함"). 조용히 통과시키지 않는다(spec §3.3 EXC) |
| G14 | 고유어 수사(«세 끼», «두 번») | spec 범위 밖(아라비아·태국·1~99 한자 숫자만). 메모 «하루 3번» → 정리 «하루 세 번»은 거짓 빨강이 된다. `clean.json`은 이를 피하고, 위험으로 기록한다 |
| G15 | 시각 표기 혼용(«9:30»·«9시 30분»·«9시») — S1 리뷰에서 나온 위험, 2026-12-09 사용자 결정 | `extractKo`는 «N시 M분»·«N시»(뒤에 «간»이 붙지 않는 시)·«HH:MM»을 모두 시각 항목 값 하나(`HH:MM`, «9시» → `09:00`)로 만든다(단계 A R2m·단계 B R2b는 이 값으로 비교). «M분» 단독(«30분 동안»)은 지금처럼 둔다. 외국어 `extractValues`는 «HH:MM»만 값 하나로 읽으므로, 단계 B R2t는 양쪽 값을 비교하기 전에 시각 값 `HH:MM`을 시·분 숫자로 펼친다(`09:30` → `9`,`30`, `09:00` → `9`). 오전/오후·12시간제 변환(«오후 3시» ↔ «15:00»)은 범위 밖 — 위험으로 남긴다 |
| G16 | 공유 토큰 없는 구절의 순서 짝짓기가 금지 반전을 놓침(«라면 금지, 사과 허용» ↔ «사과 금지, 라면 허용» 통과) — S2 리뷰에서 나온 한계, 2026-12-09 사용자 결정 | `pairClauses`의 순서 짝짓기 단계에서, 점수로 짝짓고 남은 구절이 왼쪽·오른쪽 모두 2개 이상이고 순서로 짝지을 구절들의 금지 여부가 섞여 있으면(참·거짓이 함께 있음) 순서로 짝짓지 않는다. 그 왼쪽 구절은 모두 `ambiguous`로 두고, 짝지을 오른쪽 구절은 소비한다(`unpairedRight`로 두지 않음). 금지 여부가 모두 같으면 지금처럼 순서로 짝짓는다(«1회 2정, 하루 3회» ↔ «1회 3정, 하루 2회» 기존 테스트 유지). 단계 A·B는 `ambiguous`를 Y7 노랑으로 낸다 — **S5 수정(사용자 결정)**: 노랑은 남은 구절이 양쪽 2개 이상 + 왼쪽 금지 여부가 섞임 + 양쪽 금지 구절 수가 같을 때만이다. 금지 구절 수가 다르면 어떻게 짝지어도 반전이 생기므로 순서로 짝지어 R3m/R3b 빨강을 낸다(«목욕 금지, 운동 금지» ↔ «샤워하세요, 걸으세요» 빨강) |
| G17 | R2m 구절 안 숫자 비교 기준 — S5 리뷰, 2026-12-09 사용자 결정 | 짝지은 구절의 숫자는 항목별 **다중집합 + 등장 순서**로 양방향 비교한다(«아침 1정 저녁 1정» → «아침 1정» 빨강, «아침 1정 저녁 2정» → «아침 2정 저녁 1정» 빨강). 비교 함수는 `numbers.ts`의 `sameByCategory`(단계 B R2b가 재사용). 정규화 불가 숫자가 있어도 나머지 숫자 비교는 계속하고 EXC를 함께 낸다. 남은 위험(모두 거짓 빨강 방향): 정리가 한 구절을 쉼표로 나누는 경우, 한 구절 안 어순만 바꾸는 경우, 메모 `기타` 값을 앞에서부터 배정하는 경우 — S11 `clean.json`은 쉼표 분리 패턴을 피한다. *(S5 worktree의 원문 행은 동기화 전에 worktree가 지워져 잃었다. S5 보고서·Story 5 Notes·완료 보고로 오케스트레이터가 다시 썼다)* |
| G18 | 단계 B 외국어 숫자 거짓 빨강 2건 — S1 리뷰 위험 ②③, 2026-12-10 오케스트레이터가 판단 지시에 따라 추천안으로 정함(둘 다 거짓 빨강 방향) | ① 베트남어(`lang === "vi"`) 번역문은 숫자 사이 쉼표 뒤 숫자가 1~2자리면 소수점(«38,5» → `38.5`), 점 뒤 숫자가 정확히 3자리면 천 단위(«1.000» → `1000`)로 읽는다. 다른 언어는 지금 규칙 그대로. ② 중국어(`lang === "zh"`) 번역문에서 수량 단위가 붙은 한자 `一`(값 1)은 R2t 다중집합 비교에서 "선택 값"으로 둔다: 한국어 쪽에 남은 `1`이 있으면 짝지어 소비하고, 없으면 버린다(一天三次 ↔ «하루 3번» 통과, 一次两片 ↔ «1회 2정» 통과). 아라비아 숫자 `1`은 선택 값이 아니다. 서수 `第一`도 같은 선택 값으로 둔다 — **S11에서 좁힘(2026-12-10 사용자 결정)**: S8 리뷰가 «2주» ↔ «两周一次» R2t 통과(backFailed면 놓침)를 보고. 선택 값은 一天·一日·一周·一个月·第一의 一로만 한정하고, 一次·一片 등은 일반 값 1로 비교한다 남은 위험(S11 보고): R2t는 단위를 보지 않으므로 기간↔횟수가 뒤바뀐 번역(«2주 동안 드세요» ↔ «一周两次»)은 통과하고, 역번역이 실패(`backFailed`)하면 놓친다 — 一 규칙과 무관한 spec R2t 설계의 한계 |
| G19 | 마침표로 이은 두 지시의 금지 반전 놓침 — S14 보고, 2026-12-10 사용자 결정 | spec §3.3 구분자가 «,»·«/»·«;»·«그리고»·«고»뿐이라 «…샤워해도 됩니다. 욕조 목욕은 2주간 하지 마세요.»가 한 구절로 묶이고, 양쪽 모두 "금지"로 판정되어 문장별 반전(R3m·R3b)을 놓친다. S11이 보고한 "마침표 미분리 거짓 빨강"과 원인이 같다. spec §3.3을 개정해 문장 끝(«.»·«?»·«!»·«。» 뒤 공백 또는 글 끝, 소수점 제외)도 구분자로 하고 Story 15에서 고친다. 재현 2건은 `docs/_local/active/medi-clear-check-engine/repro-s15/`에 보관 — **S15 결과**: 문장 끝 부호는 구절에서 뺀다. 나눔이 늘며 두 문장의 숫자를 맞바꾼 역번역이 Y7 노랑으로만 나오던 회귀를 고쳤다: 짝을 정하지 못한 구절을 왼쪽·오른쪽 묶음으로 모아 등장 순서대로 숫자를 비교해 다르면 빨강(R2m·R2b), 대조할 상대 묶음이 없으면 숫자 비교 없이 노랑. 남은 위험: 메모 쪽 후보가 갈리면 메모에 없는 숫자도 노랑으로 끝남(«샤워 금지, 샤워 허용» ↔ «3일간 샤워하지 마세요», S15 전부터), 번호 목록 «1. 샤워 금지 2. 운동 금지»는 다음 번호가 앞 구절에 붙음 |
| G20 | 서술어를 공유하는 나열의 금지 판정 — 최종 리뷰 지적, 2026-12-10 사용자 결정 | «음주, 흡연 금지»처럼 앞 명사가 뒤 금지 서술어를 공유하는 나열은 spec §3.3 구분자로 나뉘어 앞 구절이 허용으로 판정되어 반전을 놓쳤다. 맨 명사구(한 어절 명사, 또는 나열 조사 «은·는·과·와·도·랑·이랑»으로 끝나는 명사구)는 바로 뒤 구절이 금지일 때 그 구절에 합친다. 조사 없는 여러 어절 명사구가 금지 구절 바로 앞에 와서 합쳐지지 않으면 "금지 여부 불명"으로 두고, 짝이 금지든 허용이든 Y7 노랑(올바른 정리도 일부 노랑이 되는 것을 감수, 사용자 결정 "노랑으로 올리기"). «하고»·«이»·«가»는 동사·부사(«샤워하고»·«많이»)와 겹쳐 나열 조사에서 뺐다(사용자 결정). 함께 고친 것: 금지 표지 «지 말»·«지 마»(뒤 어미 조건)·«안 돼»·«면 안 되»·«않도록/않게 + 하·해·주의·조심·유의»·«금물»·«금하»·«금합»·단독 기호 x·×, 낱말 표지 «금주»·«금연»·«금식»(어절 앞), 낱말 예외 «지금»·«조금»·«방금»·«소금»(어절 앞, 원문에서 공백 무시로 제거). 남은 위험: 올바르게 풀어 쓴 나열의 거짓 빨강, 대조 «은/는»·한 어절 명사를 허용 의도로 쓴 메모의 반전 통과, 관형형 «~하는»·«좋은» 오인, 붙여 쓴 «일주일간금주» 놓침(리뷰 보고서 review-report-261210095312.md) |

### PRD 준수와 변경표
이 계획에는 PRD와 다른 새 결정이 없다. 원본 빨강 0 기준(A-13), 노랑 조건 추가(A-10), 단위 비환산(A-09), 아라비아 숫자 요청·정규화(C-05)는 이미 변경표에 있다. 위 G1~G14는 PRD가 정하지 않은 내부 계약이므로 변경표 행을 더하지 않는다. 구현 중 PRD를 따를 수 없는 경우가 생기면 그 Story에서 `docs/MediClear_PRD_결정_변경표.md`에 행을 더한다.

### 병렬 토픽과의 파일 경계 (병합 충돌 위험)
- 고치는 공유 파일: **없음**. `package.json`(새 의존성 없음), `src/domain/**`, `src/phrases/**`, `vitest.config.ts`, `fixtures/examples/{memo.txt,meds.json,index.json,examples.test.ts}`는 고치지 않는다.
- 새로 만드는 파일 중 공유 디렉터리에 있는 것: `src/data/negation.ko.json`(새 파일, 낮은 위험), `fixtures/examples/exNN/clean.json`·`fixtures/examples/exNN/injected/*.json`·`fixtures/examples/check*.ts`(새 파일). 처방 토픽이 `fixtures/examples/exNN/`에 같은 이름 파일을 만들 경우에만 충돌한다 — 처방 토픽 계획과 이름이 겹치지 않는지 병합 전에 확인한다.
- `clean.json`의 약 표는 `meds.json`과 같고 `sourceText`만 더한다(`meds.json`은 고치지 않는다).

### 구현 세션 판단 지시 (2026-12-09 사용자 지시)
- Story 구현 중 판단이 필요한 이슈는, 치명적인 오류(데이터 손실·보안·빨강을 놓치는 방향의 판정 오류 등)이거나 워크플로우 변경(Story 범위·순서·플랜 구조 변경, 다른 Story 파일 수정, 커밋 정책 변경)을 초래하는 경우가 아니면 사용자에게 묻지 않고 추천안으로 진행한다.
- 추천안으로 정한 내용은 완료 보고와 해당 Story 블록(또는 G 비고)에 기록한다.

## Story List

### [x] Story 1: 숫자 정규화와 한국어 (항목, 값) 추출
- **Type**: tdd
- **Goal**: `src/check/numbers.ts`에 숫자 정규화, 한국어 문장의 (항목, 값) 추출, 외국어 문장의 값 다중집합 추출, 정규화 불가 감지를 만든다(C1 숫자 부분).
- **Tasks**:
  - [x] T1.1 — Write table tests for digit normalization and Han numerals 1–99
    - `\p{Nd}` → ASCII(태국 `๓` → `3`, 전각 `３` → `3`), 소수점 유지(`38.5`)
    - 한자 1~99: `三`→3, `十`→10, `十二`→12, `二十`→20, `九十九`→99. `百`·`千`·`万`이 든 연속, 로마 숫자(`\p{Nl}`, 예 `Ⅲ`)는 "정규화 불가"
  - [x] T1.2 — Write table tests for Korean (category, value) extraction
    - 7개 항목: 용량(mg·g·mL·정·알·캡슐·포·방울), 횟수(회·번), 기간(일·주·개월·시간), 체온(도·°C), 시각(시·분·`HH:MM`), 날짜(`N월 N일` 조합 → 한 항목), 기타(단위 없음, 예 «열 38 넘으면», «2리터»)
    - 긴 단위 우선(`시간` > `시`, `개월` > `월`, `mL` > `m`), «1회 2정» → [(횟수,1),(용량,2)], «2주간» → (기간,2), «12월 3일» → (날짜,"12-3"), «3일» → (기간,3)
    - 값은 정규화한 문자열("38.5", "09:30")로 둔다
  - [x] T1.3 — Implement normalizeDigits, parseHanNumeral, extractKo, extractValues
    - `extractKo(text) → { items: {category, value}[], unparsable: string[] }`, `extractValues(text) → { values: string[], unparsable: string[] }`(외국어, 단위 무시)
    - 한자 숫자는 G10 규칙(뒤에 수량 단위 글자가 올 때만)
  - [x] T1.4 — Add multiset and ordered-list comparison helpers with tests
    - `sameMultiset(a, b)`, 항목별 등장 순서 목록 `byCategory(items)`
- **Completion Criteria**:
  - [x] `npx vitest run src/check/numbers.test.ts` 통과, 7개 항목마다 추출 사례 1건 이상
  - [x] 태국 숫자·전각 숫자·한자 1~99(경계 1·10·11·20·99 포함)가 ASCII 값으로 정규화되는 사례가 표 테스트에 있다
  - [x] `百`·`Ⅲ`이 든 입력은 `unparsable`에 들어가고 값 목록에 들어가지 않는 테스트가 있다
  - [x] `一起`처럼 수량 단위가 뒤따르지 않는 한자는 값으로 세지 않는 테스트가 있다(G10)
  - [x] `src/check/numbers.ts`가 AI·네트워크·`Date`를 import하거나 호출하지 않는다(`grep -nE "fetch|Date|openai" src/check/numbers.ts` 결과 0건)
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Done**: 0569c2f107d712c77b6da64826438fff44b7049e
- **Commit**: `feat(check): 숫자 정규화와 한국어 항목별 숫자 추출 추가`

### [x] Story 2: 구절 나누기·조사 제거 토큰·구절 짝짓기
- **Type**: tdd
- **Goal**: `src/check/clauses.ts`에 구절 나누기, 자체 조사·어미 목록 기반 토큰화, 구절 짝짓기를 만든다(C1 구절 부분).
- **Tasks**:
  - [x] T2.1 — Write tests for clause splitting on separators and connective -고
    - 구분: «,»·«/»·«;»·«그리고»·어절 끝 연결 어미 «고»(뒤에 공백). 예 «샤워하지 말고, 걷기는 하세요» → 2구절, «열이 나고 떨리면» → 2구절, 빈 구절은 버린다
  - [x] T2.2 — Write tests for particle/ending stripped tokens
    - 어절 끝 조사·어미(은·는·이·가·을·를·에·에서·와·과·도·만·하세요·하지·하고·드세요·마세요 등 자체 목록)를 잘라 두 글자 이상 한글 토큰만 남긴다. «샤워하지» → `샤워`, «샤워하세요» → `샤워`
    - 영문 토큰은 소문자 그대로 남긴다(spec Q-3, «PO»·«bid» → `po`·`bid`)
  - [x] T2.3 — Implement splitClauses and tokens
  - [x] T2.4 — Write tests and implement pairClauses with tie detection
    - 입력: 왼쪽 구절 목록, 오른쪽 구절 목록, 구절별 금지 여부 판정 함수. 출력: `pairs: {left, right}[]`, `ambiguous: left[]`, `unpairedLeft`, `unpairedRight`
    - 규칙: 공유 토큰 수가 가장 많은 짝을 1:1로 고른다(점수 내림차순, 같은 점수면 왼쪽·오른쪽 순서가 빠른 쪽). 점수 0인 구절은 같은 순서의 남은 구절과 짝짓는다. 최고 점수(>0) 후보가 둘 이상이고 그 후보들의 금지 여부가 다르면 `ambiguous`
- **Completion Criteria**:
  - [x] `npx vitest run src/check/clauses.test.ts` 통과
  - [x] «3일 샤워 금지, 7일 운동 금지» ↔ «7일 동안 샤워하지 마세요»에서 «7일 동안 샤워하지 마세요»가 «3일 샤워 금지»와 짝지어지는 테스트가 있다
  - [x] 공유 토큰이 없는 «1회 2정, 하루 3회» ↔ «1회 3정, 하루 2회»가 같은 순서로 짝지어지는 테스트가 있다
  - [x] 동점 후보의 금지 여부가 다를 때 `ambiguous`, 같을 때는 짝을 정하는 테스트가 각각 있다
  - [x] 구절 수가 다를 때 남은 구절이 `unpairedLeft`/`unpairedRight`로 나오는 테스트가 있다
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Done**: ebbc585b513fee4f5b1c718f6211689d7303e1d4
- **Commit**: `feat(check): 구절 나누기와 구절 짝짓기 추가`

### [x] Story 3: 금지 표지 목록과 금지 여부 판정
- **Type**: tdd
- **Goal**: `src/data/negation.ko.json`(금지 표지·예외 패턴)과 `src/check/negation.ts`(구절의 금지 여부 판정)를 만든다(C1 금지 부분).
- **Tasks**:
  - [x] T3.1 — Create src/data/negation.ko.json with markers and exception patterns
    - `{ "markers": [...], "exceptions": [...] }`. markers: «X»·«✕»·«금지»·«말기»·«하지 마»·«안 됨»·«안 됩니다»·«마세요»·«피하»·«말고»·«하지 말»(G11). exceptions: «잊지 마»·«걱정하지 마»·«빼먹지 않도록»·«놀라지 마»
    - «X»는 단독 기호(앞뒤가 영문자가 아닐 때)만 표지로 본다(«엑스레이»·영문 낱말 오검출 방지)
  - [x] T3.2 — Write table tests for isProhibition including exceptions
    - 금지: «샤워 금지»·«운전은 하지 마세요»·«술은 마시지 마세요»·«짠 음식은 피하세요»·«임의로 끊지 마세요»·«샤워하지 말고»·«술 X»
    - 금지 아님: «샤워하세요»·«먹어도 되는 약입니다»·«식사와 상관없습니다»·«약 먹는 것을 잊지 마세요»·«걱정하지 마세요»·«엑스레이 확인»
  - [x] T3.3 — Implement isProhibition with Zod-validated JSON load
    - 모듈 로드 때 Zod로 JSON 형식을 검증한다. 형식이 틀리면 예외 대신 판정 함수가 "판정 불가"를 돌려주고 호출 쪽이 EXC로 처리할 수 있게 한다
- **Completion Criteria**:
  - [x] `src/data/negation.ko.json`이 존재하고 spec §3.3의 9개 표지를 모두 포함한다(테스트로 확인)
  - [x] `npx vitest run src/check/negation.test.ts` 통과, 금지 7건·금지 아님 6건 이상의 표 테스트가 있다
  - [x] 예외 패턴 3개(«잊지 마»·«걱정하지 마»·«빼먹지 않도록»)가 각각 금지 아님으로 판정되는 테스트가 있다(spec Q-1)
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Done**: a3275c0c78bc5bc58a31e4f883612a458e585d15
- **Commit**: `feat(check): 금지 표지 목록과 금지 여부 판정 추가`

### [x] Story 4: 검사 상태 타입과 판정 공통 도우미
- **Type**: tdd
- **Goal**: `src/check/state.ts`에 `CheckState`·`Change` 스키마와 등급 계산·결과 교체·예외 노랑 감싸기 도우미를 만든다.
- **Tasks**:
  - [x] T4.1 — Define CheckStateSchema and ChangeSchema with Zod
    - `CheckState = { input: BookletInput, sentences: Sentence[], removed: {id, uncheckedCode?}[], results: CheckResult[] }` (spec §3.1)
    - `Change` = spec §3.1의 5가지 유니온. `med.fields`는 `Medication`의 편집 가능 필드(productName·dose·unitCode·frequency·slots·days·freeText)의 Partial
  - [x] T4.2 — Write tests and implement statusOf with severity order
    - R1·R2m·R2t·R2b·R3m·R3b·R4·DATA → red, Y1~Y7·EXC → yellow. 사유가 없으면 G1 규칙(`phrase`/`pass`). 가장 높은 등급(red > yellow > phrase > pass)
  - [x] T4.3 — Write tests and implement upsertResults and syncSentence helpers
    - 같은 `target`의 결과를 교체하고 새 배열을 돌려준다. 문장의 `status`·`reasons`를 결과와 맞춘다(G4). 입력 객체를 바꾸지 않는다(`Object.freeze`한 입력으로 테스트)
  - [x] T4.4 — Write tests and implement guardRule for EXC on thrown errors
    - `guardRule(rule, fn)`: `fn`이 던지면 `{ rule: "EXC", message: "검사 중 예외 (<rule>)" }` 하나를 돌려준다
- **Completion Criteria**:
  - [x] `npx vitest run src/check/state.test.ts` 통과
  - [x] 사유 조합별 `statusOf` 표 테스트(빈 사유+phrase 문장, 빈 사유+free 문장, 노랑만, 빨강+노랑, DATA만)가 있다
  - [x] 얼린(`Object.freeze`) 입력에 도우미를 적용해도 예외가 나지 않고 원본이 그대로인 테스트가 있다
  - [x] 던지는 함수를 `guardRule`로 감싸면 EXC 노랑 사유가 나오는 테스트가 있다
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Done**: 230eb46c87a58fecfec88a0467991987c0eb539f
- **Commit**: `feat(check): 검사 상태 타입과 등급 계산 도우미 추가`

### [x] Story 5: 단계 A 문장 규칙 (R1·R2m·R3m·Y7·EXC)
- **Type**: tdd
- **Goal**: `src/check/stageA.ts`에 메모 근거 문장 하나를 메모 줄과 비교하는 `checkSentenceA`를 만든다.
- **Tasks**:
  - [x] T5.1 — Write tests for R1 on missing or invalid evidence lines
    - `lines: []`, 범위 밖 인덱스, 공백만 있는 줄 → R1(G2). `checked`·`prescription` 근거 문장은 사유 없음
  - [x] T5.2 — Write tests for R2m bidirectional per-clause number comparison
    - spec C2 사례: «1회 2정, 하루 3회» → «1회 3정, 하루 2회» 빨강, 한 줄 «3일 샤워 금지, 7일 운동 금지» → «7일 샤워 금지» 빨강, «3일 동안 샤워하지 마세요» → «샤워하지 마세요» 빨강(기간 누락)
    - 통과: «3일 샤워 금지, 7일 운동 금지» → «3일 동안 샤워하지 마세요»(짝 없는 메모 구절의 숫자는 보지 않음), 메모 `기타` «열 38 넘으면» ↔ «열이 38도 넘으면»(값만 같아도 인정)
    - A-09: «2주» ↔ «14일» 빨강. 짝 없는 최종 한국어 구절에 숫자가 있으면 빨강
  - [x] T5.3 — Write tests for R3m negation reversal and Y7 cases
    - 빨강: «샤워 금지, 걷기 허용» → «샤워 허용, 걷기 금지», 메모 «샤워하지 마세요» → «샤워하세요», 짝 없는 최종 구절에 금지 표지
    - 노랑 Y7: 짝 모호(«지시 대응 불명확 — 확인 필요»), 금지 표지·숫자 없는 짝 없는 최종 구절(«지시 누락·추가 의심 — 확인 필요»)
  - [x] T5.4 — Write tests for EXC on unparsable numbers
    - 정규화 불가 숫자가 있으면 그 숫자 비교를 하지 않고 노랑 EXC "숫자 비교 불가 (R2m)"
  - [x] T5.0 — Unify Korean time notation into one HH:MM item in extractKo (G15)
    - `src/check/numbers.ts`의 `extractKo`를 고친다: «9시 30분» → (시각,"09:30") 한 항목, «9시» → (시각,"09:00"), «9:30» → (시각,"09:30"). «3시간»은 기간 그대로. `numbers.test.ts`에 표 사례를 더한다(Story 1 기존 테스트는 계속 통과)
  - [x] T5.6 — Mark mixed-prohibition order pairing as ambiguous in pairClauses (G16)
    - `src/check/clauses.ts`의 순서 짝짓기 단계를 G16대로 고치고 `clauses.test.ts`에 «라면 금지, 사과 허용» ↔ «사과 금지, 라면 허용» → 왼쪽 두 구절 `ambiguous` 사례를 더한다(Story 2 기존 테스트는 계속 통과)
  - [x] T5.5 — Implement checkSentenceA using numbers, clauses, negation
    - 최종 한국어는 G3. 근거 메모는 `lines`의 줄들을 줄 단위로 구절로 나눠 합친다. 각 규칙을 `guardRule`로 감싼다
- **Completion Criteria**:
  - [x] `npx vitest run src/check/stageA.test.ts` 통과
  - [x] 메모 «아침 9:30에 드세요» ↔ 정리 «아침 9시 30분에 드세요»가 R2m 통과, «9시 30분» ↔ «9시»는 R2m 빨강인 테스트가 있다(G15)
  - [x] 메모 «라면 금지, 사과 허용» ↔ 정리 «사과 금지, 라면 허용»이 통과가 아니라 Y7 노랑 이상인 테스트가 있다(G16)
  - [x] R1·R2m·R3m·Y7·EXC마다 통과 1건·위반 1건 이상의 테스트가 있다
  - [x] spec C2의 문장 사례 5건(«1회 2정, 하루 3회»·한 줄 두 지시·기간 누락·구절 반전·«샤워하세요»)이 모두 빨강인 테스트가 있다
  - [x] `checked`·`prescription` 근거 문장에는 R1·R2m·R3m 사유가 나오지 않는 테스트가 있다
  - [x] 검수 문장 코드로 치환된 `memo` 근거 `phrase` 문장이 `phraseText('ko', code)`로 검사되는 테스트가 있다(G3)
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Notes** (구현 중 결정):
  - Task ID `T5.0b`는 점검 스크립트가 읽지 못해(`T\d+\.\d+\b`) `T5.6`으로 바꿨다(사용자 승인).
  - 리뷰 B1·S3는 사용자 결정으로 G16 수정·G17 신설. S1·S2(정규화 불가 숫자가 정상 숫자 변경을 가리지 않음, 짝 없는 구절의 정규화 불가 숫자도 R2m)는 spec 범위 안의 빨강 강화로 반영.
  - 추천안으로 진행: R1이면 R2m·R3m·Y7 생략, 금지 판정 불가(`undeterminable`)는 R3m 대신 EXC «금지 표현 비교 불가 (R3m)». 재리뷰 지적(쉼표 분리·메모 `other` 배정 순서로 생기는 거짓 빨강)은 G17 위험으로 기록만 함. 분 0~59 검증·«9시 반»·ambiguous 구절 숫자 비교·CRLF 명시는 거짓 통과로 이어지지 않아 범위 밖. simplify 정리로 G17 비교를 `numbers.ts`의 `sameByCategory`로 옮김(단계 B R2b 재사용), `clauses.ts`의 boolean 판정 타입을 `IsProhibited`로 바꿈. 재시험 명령 `npx vitest run src/check/`(완료 기준 밖)은 승인 질문 없이 실행.
- **Done**: eed529de4063b2deae2746dcc7de2c1a067ae9e0
- **Commit**: `feat(check): 단계 A 문장 규칙 R1·R2m·R3m·Y7 추가`

### [x] Story 6: 단계 A 약 표 행 규칙 (R4·Y1~Y4·Y6)
- **Type**: tdd
- **Goal**: `src/check/stageA.ts`에 약 표 행 하나를 판정하는 `checkMedA`를 더한다.
- **Tasks**:
  - [x] T6.1 — Write tests for R4 against sourceText respecting manualFields
    - `source: "pdf"|"text"`에서 `dose`·`frequency`·`days` 값이 `sourceText`의 숫자에 없으면 R4(`field`에 필드 이름). `manualFields`에 든 필드는 제외, 나머지는 계속 적용(spec §3.5 예: 횟수만 고치면 원문에 없는 일수는 빨강 유지)
    - `krcore`는 R4 대상 아님. `sourceText`가 없거나 빈 값이면 노랑 EXC(G13)
  - [x] T6.2 — Write tests for Y1, Y2, Y3 field checks
    - Y1: 정기 약의 `productName` 빈 값·`dose`·`unitCode`·`frequency`·`days` 없음·`slots` 빈 배열, `irregular`인데 `freeText`가 비었음(spec §3.2)
    - Y2: 횟수 1~4 밖, 일수 1~90 밖(경계 0·1·4·5, 1·90·91)
    - Y3: 칸 수 ≠ 횟수, 같은 칸 중복, `slotsDefaulted: true`
  - [x] T6.3 — Write tests for Y4 unknown ingredient and Y6 irregular
    - Y4: `fixtures/phrases/unknown-product.json` 두 행 → Y4, `ingredientCode` `C08CA01` 행 → Y4 없음(`lookupIngredient` 사용)
    - Y6: `irregular: true` → Y6("자유 용법 문장")
  - [x] T6.4 — Implement checkMedA with guardRule per rule
- **Completion Criteria**:
  - [x] `npx vitest run src/check/stageA.test.ts` 통과
  - [x] R4·Y1·Y2·Y3·Y4·Y6마다 통과 1건·위반 1건 이상의 테스트가 있다
  - [x] `manualFields: ["frequency"]`인 행에서 R4가 `frequency`에는 없고 원문에 없는 `days`에는 남는 테스트가 있다
  - [x] `sourceText` 없는 `text` 행이 EXC 노랑이 되는 테스트가 있다(G13)
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Notes** (구현 중 결정):
  - **R4 항목별 대조(리뷰 SHOULD-1, 2026-12-09 사용자 결정)**: 원문 전체 숫자 묶음 대조는 제품명 «5mg»의 5를 일수 근거로 인정하고 값 뒤바뀜(횟수↔일수)을 놓쳤다. 원문을 `extractKoWithUnits`(numbers.ts 신규, `extractKo` 반환 형태는 그대로)로 읽고 dose=용량 항목, frequency=횟수 항목, days=단위 «일»(«일분» 포함)인 기간 항목에서만 찾는다. 단위 없는 `기타` 숫자는 모든 필드에 인정, 시각·체온·날짜는 근거 아님, 기간 환산 없음(«2주»≠14). 남은 위험: 한 원문에 약이 여럿이면 다른 약의 값이 근거로 인정될 수 있다(놓침 방향), «1/2정»은 거짓 빨강(고치면 `manualFields`로 빠짐).
  - 추천안으로 진행: 대조할 필드가 없으면(값 없음·모두 `manualFields`) 원문이 없어도 EXC를 내지 않는다. «.5»는 줄 시작·공백 뒤일 때만 0.5로 보정(«3회.5일분» 거짓 빨강 방지). 정규화 불가 숫자는 빠진 값이 있을 때 R4 유지 + EXC «숫자 비교 불가 (R4)». Y1은 빠진 칸을 사유 하나에 모은다. irregular 행은 횟수 Y2·Y3에서 빼고 일수 Y2는 적용(리뷰 SHOULD-2). 재시험 명령 `npx vitest run src/check/`(완료 기준 밖)은 승인 질문 없이 실행.
  - simplify 정리: 사유 문구 상수화, `isBlank` 재사용, `KoUnit` 타입으로 R4 단위 문자열을 단위 표에 묶음, `KoExtraction` 제네릭화, 테스트 픽스처 헬퍼(`slotsOf`·`unknownLookup`) 공유. `.5` 보정을 numbers.ts로 내리는 안은 `extractKo`·`extractValues` 동작을 바꾸므로 건너뜀.
- **Done**: d928300448cdb2b6d31bb68e3d24063ad98a9f4e
- **Commit**: `feat(check): 단계 A 약 표 행 규칙 R4·Y1~Y4·Y6 추가`

### [x] Story 7: checkStageA — 같은 검수 문장 합치기와 전체 판정
- **Type**: tdd
- **Goal**: `checkStageA(state)`가 같은 검수 문장을 합치고 모든 문장·약 표 행의 결과를 만들어 `src/check/index.ts`로 공개한다.
- **Tasks**:
  - [x] T7.1 — Write tests for merging checked and memo sentences with same code
    - `checked` 근거 문장과 같은 `code`의 `memo` 근거 문장이 있으면 `checked` 문장을 `sentences`에서 빼고 `memo` 문장만 남긴다. `input.checkedCodes`는 그대로(spec §3.1)
  - [x] T7.2 — Write tests for checkStageA results, status, and immutability
    - 모든 문장(`removed` 제외)·모든 약 표 행의 `CheckResult`가 `state.results`와 반환 `results`에 있다. 문장의 `status`·`reasons`가 결과와 같다. 입력 `state`는 바뀌지 않는다
  - [x] T7.3 — Implement checkStageA in stageA.ts
  - [x] T7.4 — Create src/check/index.ts exporting checkStageA and state types
- **Completion Criteria**:
  - [x] `npx vitest run src/check` 통과
  - [x] 합치기 테스트: 합친 뒤 같은 `code` 문장이 하나이고 `evidence.type === "memo"`, `checkedCodes`가 입력과 같다
  - [x] 얼린 입력 `state`로 `checkStageA`를 불러도 예외가 없고 입력이 그대로인 테스트가 있다
  - [x] `src/check/index.ts`가 `checkStageA`를 내보낸다
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Notes** (구현 중 결정):
  - **removed 문장 결과 보존(리뷰 SHOULD-1·2, 2026-12-10 사용자 결정)**: `removed` 문장도 판정해 `state.results`와 문장 `status`·`reasons`에 남기고, 반환 `results`에서만 뺀다(G4). 빼기 → 단계 A 재호출 → 되돌리기 뒤에도 그 문장의 빨강이 `state.results`에 남아 S10 `computeLock`이 놓치지 않는다. 합쳐져 빠진 checked 문장처럼 사라진 대상의 결과는 남기지 않는다. 합치기는 `removed` 문장을 제외한다(removed memo 문장은 짝으로 쓰지 않고 removed checked 문장은 지우지 않는다).
  - 짝 찾기 키: checked 쪽 `evidence.code`, memo 쪽 `sentence.code`(도메인 타입상 유일한 조합). `checkStageA`는 문장 `reasons`를 단계 A 사유로 덮어쓰므로 단계 B보다 먼저 부른다(JSDoc에 전제로 적음 — S8·S9 참고).
  - simplify: 결과 조립에서 약 결과를 거르는 필터·`syncSentences`에 약 결과 넘기기를 정리. 테스트 픽스처 공용 모듈 추출(이전 Story 테스트 파일 수정 필요)·합치기 함수의 state.ts 이동(spec이 checkStageA 안 합치기를 정함)은 건너뜀. 재시험 명령은 완료 기준 리터럴이라 승인 질문 없이 실행.
- **Done**: 901b108e3ee9a1636f3df22f197a9e6bdbf75c75
- **Commit**: `feat(check): 단계 A 전체 판정과 같은 검수 문장 합치기 추가`

### [x] Story 8: 단계 B (R2t·R2b·R3b·Y5·Y7)와 checkStageB
- **Type**: tdd
- **Goal**: `src/check/stageB.ts`와 `checkStageB(state, sentenceId)`로 `free` 문장 하나를 `translateState`에 따라 검사하고 단계 A 사유와 병합한다(C3).
- **Tasks**:
  - [x] T8.1 — Write tests for R2t multiset, R2b ordered per-clause, R3b per-clause
    - R2t: 한국어 값 다중집합 ↔ 번역문 값 다중집합(태국 숫자 번역문 포함), 순서 무시. 비교 전 양쪽 시각 값 `HH:MM`을 시·분 숫자로 펼친다(G15): «9시 30분» ↔ «9:30 a.m.»·«9点30分» 통과
    - R2b: 구절 짝마다 항목별 값 목록이 순서까지 같음. «1회 2정, 하루 3회» ↔ 역번역 «1회 3정, 하루 2회» 빨강. 숫자 있는 짝 없는 구절 빨강
    - R3b: «샤워하지 말고, 걷기는 하세요» ↔ «샤워하고, 걷기는 하지 마세요» 빨강, «걷기 허용, 샤워 금지» ↔ «걷기 허용» 빨강, 금지 표지·숫자 없는 짝 없는 구절은 Y7 노랑(양쪽 모두)
    - 정규화 불가 숫자 → EXC "숫자 비교 불가 (R2t)" 등
    - G18: vi «38,5» ↔ «38.5도» R2t 통과, vi «1.000» 처리, zh «一天三次» ↔ «하루 3번» R2t 통과, zh 아라비아 `1` 누락은 여전히 빨강
  - [x] T8.2 — Write tests for the three translateState rows in spec §3.4
    - `ok`: R2t·R2b·R3b. `backFailed`: R2t만 + 사유 "역번역 없음 — 금지 표현·숫자 순서 검사 못 함"(Y5), 빨강 있으면 빨강 아니면 노랑. `forwardFailed`: 검사 없음 + Y5, 빨강 있으면 빨강 아니면 노랑
    - `notNeeded`이거나 `free`가 아닌 문장, 없는 `sentenceId` → 상태 그대로, `results: []`
  - [x] T8.3 — Write tests that stage A red survives stage B failure and re-runs
    - 단계 A R3m 빨강 문장에 `forwardFailed`로 단계 B → 빨강 유지·R3m 사유 남음. `checkStageB`를 두 번 불러도 단계 B 사유가 겹치지 않는다(G5)
  - [x] T8.4 — Implement stageB.ts and export checkStageB from index.ts
- **Completion Criteria**:
  - [x] `npx vitest run src/check` 통과
  - [x] R2t·R2b·R3b·Y5마다 통과 1건·위반 1건 이상의 테스트가 있다
  - [x] spec §3.4 표의 세 행(`ok`·`backFailed`·`forwardFailed`)이 각각 테스트된다
  - [x] 단계 A 빨강이 단계 B 실패로 지워지지 않는 테스트가 있다
  - [x] `src/check/index.ts`가 `checkStageB`를 내보낸다
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Notes** (구현 중 결정, 판단 지시에 따라 추천안으로 정함):
  - **빈 글·빠진 글**: `ok`라도 번역문이 없거나 빈 글·공백뿐이면 `forwardFailed`처럼 Y5(«번역 없음 — 다시 번역 필요», field `translated`)만, 역번역이 그렇다면 `backFailed`처럼 R2t + Y5(field `backTranslated`).
  - **field 배정(G5)**: R2t와 그 EXC는 `translated`, R2b·R3b·Y7과 그 EXC는 `backTranslated`. `guardRule`에 선택 인자 `field`를 더해 «검사 중 예외» EXC에도 단다.
  - **R2t 펼치기**: G15 시각 펼치기에 더해 한국어 날짜 값 `12-3`도 월·일 숫자로 펼친다. 정규화 불가 숫자는 R2m과 같이 나머지 비교를 계속하고 EXC를 함께 낸다(zh «一百毫克»는 거짓 빨강).
  - **R2b**: 값·순서가 같고 한쪽 단위만 빠진 경우(«38도» ↔ «38»)는 통과. 짝 없는 구절은 양쪽 모두 본다(숫자 → R2b 빨강, 금지 표지 → R3b 빨강, 둘 다 없음 → Y7). `ambiguous` 구절은 Y7만 내고 R2b로 비교하지 않는다(R2t가 전체 숫자 대조).
  - **G18 보강(리뷰 B1)**: vi 천 단위 점은 0이 아닌 1~3자리로 시작하는 `.ddd` 묶음에만 적용한다(«0.125»는 소수 — 0.125mg ↔ 125mg 빨강을 놓치던 문제). zh 선택 값은 수량 단위가 붙은 한자 一과 서수 第一만, `十一`·아라비아 `1`·zh 아닌 언어의 一은 필수 값.
  - **removed 문장**: `checkStageB`는 호출자가 문장을 지정하므로 `removed`여도 판정한다.
  - **남은 위험**: ① vi 공백 없이 쉼표로 이은 정수(«3,2»)는 소수로 읽혀 거짓 빨강. ② zh 선택 값 一 때문에 번역문이 `一`+단위 수량을 새로 더해도 R2t가 잡지 못한다(«2주» ↔ «两周一次»). `ok`에서는 R2b가 역번역의 더해진 숫자로 잡지만 `backFailed`에서는 놓친다 — G10의 "놓침 방향 오류 없음" 전제의 예외(리뷰 N1). ③ `translateState`가 나중에 `notNeeded`로 바뀌면 이전 단계 B 사유가 남는다(현재 흐름에서는 생기지 않음).
  - simplify: stageA·stageB가 같이 쓰는 `cachedJudge`(negation.ts)·`hasNumbers`(numbers.ts)·`memoize`·`isBlank`·`dedupeReasons`(field 포함 키, state.ts)를 공유 모듈로 옮기고, zh 一 판정 중복을 한 번으로 줄였다. `extractValues` 래퍼 제거·사유 생성 도우미·시각 형식 도우미는 건너뜀(공개 API·테스트 변경 대비 이득 작음). 재시험 명령은 완료 기준 리터럴이라 승인 질문 없이 실행.
- **Done**: 6084a121b07a80c7b52d7b0d6e4afc3a9e896a1c
- **Commit**: `feat(check): 단계 B 번역·역번역 검사 추가`

### [x] Story 9: recheck — 고친 대상만 다시 판정
- **Type**: tdd
- **Goal**: `src/check/recheck.ts`의 `recheck(state, change)`가 spec §3.5 표대로 영향받는 항목만 다시 판정하고 확인 상태를 되돌린다(C4 앞부분).
- **Tasks**:
  - [x] T9.1 — Write tests for sentence change re-running stage A only for it
    - `ko`·`evidenceLines`·`code` 변경 → 그 문장만 단계 A, `confirmed: false`. 검수 문장(`phrase`)의 `ko`를 고치면 `kind: "free"`, `code` 제거, `aiTranslated: true`. `free` 문장이면 번역 지움 + `forwardFailed` + Y5(G6). 다른 문장의 결과·`confirmed`는 그대로
  - [x] T9.2 — Write tests for memoLine change affecting sentences using that line
    - 줄 수정·추가(`line === lines.length`)로 `input.memo`가 바뀌고, 그 줄을 근거로 쓰는 모든 문장만 단계 A·`confirmed: false`. R1 문장이 새 줄을 근거로 고르면 R1이 풀린다. 범위 밖 `line`은 상태 그대로(G12)
  - [x] T9.3 — Write tests for med change with manualFields and R4 retention
    - `fields` 적용 + `manualFields`에 바꾼 필드 이름 추가(중복 없음). 그 필드만 R4에서 빠지고 바꾸지 않은 필드의 R4 빨강은 남는다. 행과 `prescription` 근거 문장 `confirmed: false`. 정기 약이면 복용 문장 `ko`를 `fillDose('ko', med)`로 다시 만들고, `irregular`이면 `freeText`로 `free` 문장을 다시 만든다(G6). `slots` 변경 시 `slotsDefaulted: false`, `productName` 변경 시 `ingredientCode` 제거(G12)
  - [x] T9.4 — Write tests for remove and restore with uncheckedCode
    - 합친 문장·체크 문장 [빼기]: `checkedCodes`에 그 `code`가 있으면 뺀 새 `input`과 `removed`에 `{id, uncheckedCode}`. 체크 안 한 치환 문장은 `{id}`만. [되돌리기]: `uncheckedCode`가 있을 때만 `checkedCodes`에 다시 넣는다. 결과·`confirmed` 불변
  - [x] T9.5 — Implement recheck.ts and export recheck from index.ts
- **Completion Criteria**:
  - [x] `npx vitest run src/check` 통과
  - [x] spec §3.5 표의 네 행(문장·메모 줄·약 표 행·[빼기])이 각각 테스트된다
  - [x] `manualFields`에 든 필드만 R4에서 빠지고 나머지 필드의 R4 빨강이 남는 테스트가 있다(C4)
  - [x] 영향받지 않은 문장의 `CheckResult`와 `confirmed`가 바뀌지 않는 테스트가 있다
  - [x] 얼린 입력 `state`로 `recheck`를 불러도 입력이 그대로인 테스트가 있다
  - [x] `src/check/index.ts`가 `recheck`를 내보낸다
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Notes** (구현 중 결정, 판단 지시에 따라 추천안으로 정함):
  - **시그니처**: `recheck(state, change, options: StageAOptions = {})` — 세 번째 인자는 테스트용 주입. 두 인자 공개 시그니처는 그대로.
  - **문장 `code` 변경**: 그 코드의 검수 문장(`phrase`, `aiTranslated: false`, `notNeeded`, 번역 삭제). `ko`는 `phraseText('ko', code)` → 없으면 `change.ko` → 이전 `ko`. `code`와 `ko`가 함께 오면 `code` 우선.
  - **문장 `ko` 변경**: 같은 값이면 종류·번역 유지, 다시 판정·확인 전만. 다른 값이면 `phrase`뿐 아니라 `dose` 문장도 `free`가 된다(G6 번역 초기화). 근거 줄만 바꾸거나 메모 줄 수정에 걸린 `free` 문장은 한국어가 그대로라 번역·단계 B 사유를 남긴다.
  - **`evidenceLines` 변경**: 근거를 `{type:'memo', lines}`로 바꾼다(`checked`·`prescription` 문장도 R1·R2m·R3m을 받는 더 엄격한 쪽).
  - **메모 줄**: 영향 범위는 `evidence.lines`에 그 줄이 든 `memo` 근거 문장. **줄바꿈이 든 `text`는 상태 그대로**(리뷰 HIGH: 뒤 줄 번호가 밀려 다른 문장의 이전 통과·확인이 남아 빨강을 놓치던 문제). #4·#5 계약 — 메모 줄 고치기는 한 줄 단위만 받는다.
  - **약 표 행**: 값이 실제로 달라진 필드만 `manualFields`에 더한다(같은 값 재입력은 R4 빨강 유지 — 빨강을 숨기지 않는 쪽). `slotsDefaulted: false`·`ingredientCode` 제거도 실제로 바뀐 경우만. 행 근거 문장은 `evidence.medIndex`로 찾는다. 복용 문장은 `fillDose` 실패 시 이전 `ko`를 남긴다(행 Y1 또는 S10 DATA가 알림). `results` 순서는 행 결과 → 행 근거 문장 결과.
  - **뺀 문장을 고칠 때**: 다시 판정하고 `results`에도 넣는다. **[빼기] 코드**: `checked` 근거면 `evidence.code`, 아니면 `sentence.code`. 없는 id·이미 뺀 문장 빼기, 빼지 않은 문장 되돌리기는 상태 그대로. 되돌릴 때 이미 있는 코드는 중복으로 넣지 않는다.
  - **다른 파일**: `stageB.ts`가 `Y5_FORWARD`·`isStageBReason`, `stageA.ts`가 `phraseKoLookup`, `state.ts`가 `MedFieldsSchema`를 내보낸다(동작 변경 없음).
  - simplify: 약 표 필드 목록을 `MedFieldsSchema`에서 얻기, G3 조회 공유(`phraseKoLookup`), 번역 필드 제거 도우미, [빼기] 분기 합치기. 건너뜀: 단계 A/B 사유 병합 공통 도우미(stageA·stageB 설계 변경이 큼), `definedFields`의 `as` 제거(린트 `noAccumulatingSpread`와 충돌), 메모 split·results 재구성 미세 효율, 테스트 빌더 공용 모듈.
  - **남은 위험**: ① 원문 해석이 틀린 거짓 R4 빨강은 같은 값 재입력으로 풀리지 않는다(#5 화면 흐름 확인 필요). ② `fillDose` 실패 시 복용 문장이 이전 문구로 남고 문장 자체엔 사유가 없다(사전에 없는 `unitCode`·`mealCode`는 Y1도 없음 — S10에서 복용 문장 노랑 여부 결정). ③ `checkStageA` 전에 같은 코드의 memo 치환 문장을 빼면 checked 문장이 남았는데 체크가 해제된다(지금 흐름에선 생기지 않음). ④ 합친 검수 문장의 `ko`를 고치면 `checkedCodes`에 코드만 남는다(#5에 알림). ⑤ 복용 문장에 `evidenceLines`를 주면 memo 근거가 되어 이후 행 수정으로 다시 만들어지지 않는다. ⑥ #4는 `recheck`가 번역을 지운 문장(forwardFailed + Y5)을 다시 번역하고 `checkStageB`를 불러야 한다(G6).
- **Done**: 18fe17f9831b348d6bfbaf9e3325234fd54121bd
- **Commit**: `feat(check): 고친 항목만 다시 판정하는 recheck 추가`

### [x] Story 10: computeLock — 출력 잠금과 문장 틀 완비
- **Type**: tdd
- **Goal**: `src/check/lock.ts`의 `computeLock(state, phrases?)`가 `BookletCheck`(`outputLocked`·`lockReasons`·`missingTemplates`·DATA 사유를 더한 `results`)를 계산한다(C4 뒷부분).
- **Tasks**:
  - [x] T10.1 — Write tests for each lock reason alone and all-clear
    - `unconfirmed`: 빼지 않은 문장 또는 약 표 행 중 `confirmed: false`가 하나라도 있음(뺀 문장은 제외)
    - `red`: 빼지 않은 대상에 R 규칙 사유가 있음(G7)
    - `noWardPhone`: `input.wardPhone.trim() === ""`
    - `missingTemplate`: 아래 T10.2
    - 넷 각각 단독으로 `outputLocked: true`·`lockReasons`가 그 하나뿐이고, 넷 다 없을 때만 `outputLocked: false`·`lockReasons: []`
  - [x] T10.2 — Write tests for missing templates with injected LoadPhrasesResult
    - `{ok:false, errors:[{lang:<선택 언어>, path:"templates.dose"}]}` → `missingTemplates`에 `"<lang>:templates.dose"`, 선택 언어 파일 전체를 못 쓰므로 그 언어의 교육 코드·단위·칸·식사를 쓰는 문장·행에 DATA 사유
    - 다른 언어만 깨짐 → 잠그지 않음(G9). `ok:true`이고 체크 코드가 언어 파일에 없는 코드(`education.<code>`) → 그 문장에 DATA, `missingTemplate`. 약 행의 `unitCode`가 언어 파일에 없음 → 그 행에 DATA
    - DATA 사유가 붙은 대상은 `status: "red"`지만 `lockReasons`에 `red`는 없다
  - [x] T10.3 — Implement lock.ts and export computeLock from index.ts
    - 기본값 `phrases = loadPhrases()`. 입력 `state`를 바꾸지 않는다
- **Completion Criteria**:
  - [x] `npx vitest run src/check` 통과
  - [x] `unconfirmed`·`red`·`noWardPhone`·`missingTemplate` 네 이유가 각각 단독으로 잠그는 테스트 4건과, 넷 다 없을 때 열리는 테스트 1건이 있다(C4)
  - [x] 문장·행에 속하지 않는 틀 누락이 `missingTemplates`에만 들어가고, 문장·행 틀 누락은 해당 `CheckResult`에 DATA 사유로 들어가는 테스트가 각각 있다
  - [x] 확인 완료 상태(`confirmed: true` 전부)에서 `recheck`로 문장 하나를 고치면 `computeLock`이 다시 `unconfirmed`로 잠그는 테스트가 있다
  - [x] `src/check/index.ts`가 `checkStageA`·`checkStageB`·`recheck`·`computeLock` 네 함수를 모두 내보낸다
  - [x] `npm test` 통과(커버리지 lines·functions·branches·statements 80% 이상 유지)
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Notes** (구현 중 결정, 판단 지시에 따라 추천안으로 정함):
  - **`lockReasons` 순서**: `unconfirmed`·`red`·`noWardPhone`·`missingTemplate` 고정.
  - **red 판정**: 빼지 않은 대상의 모든 결과 사유와 문장 자체 `reasons`를 함께 본다(둘이 어긋나거나 결과가 겹쳐도 빨강을 숨기지 않는 쪽, 리뷰 HIGH). 잠금 규칙은 등급표(`statusOf`)에서 빨강인 규칙 중 DATA를 뺀 것으로 파생한다(새 R 규칙 누락 방지).
  - **`ok:false`이고 오류 목록이 빔**(리뷰 HIGH): 선택 언어·ko·ingredients 모두 `<part>:*`로 `missingTemplates`에 넣고 모든 틀을 없다고 보아 문장·행에 DATA. `<part>:*` 표기는 #5에 알릴 계약이다.
  - **`ok:false`인데 선택 언어·ko 오류는 없음**: 대조할 데이터가 없으므로 틀이 있다고 보고 잠그지 않는다(G9). 이 경우 사전에 없는 코드를 못 잡는 것은 남은 위험(다른 언어 파일이 깨진 배포 데이터에서만 생김).
  - **Story 9 남은 위험 ②**: 사전에 없는 `unitCode`·`mealCode`·칸은 그 행과, 그 행을 근거로 만든 복용 문장(`dose`, `evidence.medIndex`) 둘 다에 DATA를 단다. 없는 행을 가리키는 복용 문장은 받지 않는다.
  - **DATA 사유 형식**: `{rule:'DATA', message:'문장 틀 없음 — <lang>:<영역>.<키>', field?}`(행은 `unitCode` 또는 `slots`). #5에 알릴 계약이다.
  - **`results`**: `state.results` 전체에서 이전 DATA를 지우고 이번 DATA를 더한 뒤 `statusOf`로 다시 계산한다(앞선 사유 유지, 같은 입력이면 같은 결과). 결과가 없던 DATA 대상은 뒤에 새 결과로 붙인다. `missingTemplates`에는 책자 단위만 넣는다.
  - **뺀 문장**은 확인·빨강·DATA 판정에서 모두 빠진다. 약 표 행은 뺄 수 없으므로 모두 본다.
  - simplify: 깨진 데이터 판정 한 번(`brokenParts`), `reasonLookup`·`DataEntry.kind` 제거, 식 정리. 건너뜀: `state.ts` `targetKey` 공유·`applyResults` 도우미·DATA 덧씌우기 구조(범위 밖 파일 변경), 테스트 공용 도우미(`deepFreeze` 등 기존 중복).
- **Done**: dc92acf5a543a5795a24258c97348265ba99420f
- **Commit**: `feat(check): 출력 잠금과 문장 틀 완비 계산 추가`

### [x] Story 11: 예시 10건 원본 상태 파일과 원본 빨강 0 테스트
- **Type**: tdd
- **Goal**: `fixtures/examples/exNN/clean.json` 10개와 공통 로더·실행 도우미를 만들고, 오류를 넣지 않은 원본 10건에서 빨강이 0개임을 테스트로 고정한다(C5 원본 부분, 변경표 A-13).
- **Tasks**:
  - [x] T11.1 — Write fixture loader and runAll helper in fixtures/examples/checkFixtures.ts
    - `CheckStateSchema`로 파일을 파싱한다. `runAll(state)`: `checkStageA` → `translateState !== "notNeeded"`인 모든 `free` 문장에 `checkStageB`
  - [x] T11.2 — Write fixtures/examples/check.clean.test.ts asserting zero red
    - 10건 모두: 스키마 통과, `input.memo`가 `memo.txt`와 같음, `input.meds`가 `meds.json`과 `sourceText`를 뺀 나머지가 같음, `runAll` 결과 빨강 0(노랑 허용)
    - 10건 전체로: 언어 `en`·`zh`·`vi`·`th`가 각각 1건 이상, 태국 숫자를 쓴 번역문 1건 이상, `checked` 문장·치환된 `memo` 근거 `phrase` 문장·같은 코드 합치기 대상이 각각 1건 이상
  - [x] T11.3 — Hand-write clean.json for ex01–ex10 with organize and translation results
    - 메모 줄마다 정리된 한국어 문장(`memo` 근거, 0부터 센 줄 번호), 체크 문장, 복용 문장(`dose`, `prescription` 근거), 필요시 약의 자유 용법 문장(`free`, `prescription` 근거)과 번역·역번역을 손으로 채운다. 실제 AI 응답을 쓰지 않는다(spec §3.7)
    - 약 표에 `sourceText`(처방 텍스트 원문 줄)를 더한다. 고유어 수사로 숫자를 바꿔 쓰지 않는다(G14)
  - [x] T11.4 — Tune negation.ko.json exceptions only if a clean case is falsely red
    - 거짓 빨강이 나오면 엔진·데이터를 고친다(픽스처를 맞추려고 문장 뜻을 바꾸지 않는다). 고친 내용은 Story 1~10 테스트도 함께 통과해야 한다
- **Completion Criteria**:
  - [x] `fixtures/examples/ex01`~`ex10`에 `clean.json`이 각각 있다
  - [x] `npx vitest run fixtures/examples/check.clean.test.ts` 통과 — 10건 모두 빨강 0
  - [x] 10건의 `input.memo`·`input.meds`가 foundation `memo.txt`·`meds.json`과 일치하는(`sourceText` 제외) 테스트가 있다
  - [x] 기존 `fixtures/examples/examples.test.ts`와 `meds.json`·`memo.txt`·`index.json`이 바뀌지 않는다(`git diff --stat`에 나타나지 않음)
  - [x] `npm test`·`npm run lint`·`npm run typecheck` 통과
- **Notes**:
  - G18 ② 범위 축소(2026-12-10 사용자 결정, 오케스트레이터 전달): 중국어 一의 "선택 값" 규칙이 너무 넓어 «2주» ↔ «两周一次»가 R2t를 통과했다(backFailed면 빨강을 놓침). `numbers.ts`의 `extractForeignValues`가 一을 선택 값으로 두는 경우를 一天·一日·一周·一个月와 서수 第一로만 좁히고, 一次·一片 등 다른 단위가 붙은 一은 일반 값 1로 엄격히 비교한다. 테스트: «2주» ↔ «两周一次» R2t 빨강, «하루 3번» ↔ «一天三次» 통과, «하루 1회» ↔ «一天一次» 통과. 이 조정은 S11 커밋에 함께 넣는다. G18 행 갱신은 오케스트레이터가 한다
  - 원본 작성 중 확인한 위험(판단 지시에 따라 추천안으로 진행): 마침표로는 구절이 나뉘지 않아, 두 문장이 든 메모 줄의 일부만 다른 문장(예: 체크 코드로 치환)으로 옮기면 R3m 등 거짓 빨강이 난다(ex07 «… 드세요. 임의로 끊지 마세요.»를 NO_STOP으로 치환 시 R3m). `clean.json`은 그런 줄을 한 `free` 문장으로 두고, 치환 사례는 ex02 «단 음료와 술은 피하세요.» → «단 음료는 피하세요.» + NO_ALCOHOL로 만들었다. «받고»·«하시고»처럼 «고»로 끝나는 어절이 구절을 새로 나누므로 역번역에서 피했다. 원본 거짓 빨강이 없어 `negation.ko.json`은 바꾸지 않았다
  - 一 조정 뒤 남은 위험(S11 리뷰, G18 갱신 때 반영 권고): 一天·一周를 선택 값으로 두므로 «2주 동안 드세요» ↔ «一周两次», «3일 동안» ↔ «一天三次»처럼 기간과 횟수가 뒤바뀐 번역은 R2t를 통과한다(backFailed면 놓침). 一个星期는 필수 값 1, 一星期는 숫자로 세지 않아 거짓 빨강 방향이다
- **Done**: 5565365fe0816951c9f4cabb1c3f3d190e66f582
- **Commit**: `test(fixtures): 예시 10건 원본 상태와 원본 빨강 0 테스트 추가`

### [x] Story 12: 오류 주입 판 — 근거 없는 문장
- **Type**: tdd
- **Goal**: 근거 없는 문장(R1) 주입 사례 10개 이상과 주입 판 공통 테스트를 만든다(C5 첫 범주).
- **Tasks**:
  - [x] T12.1 — Write fixtures/examples/check.injected.test.ts for all injected cases
    - `fixtures/examples/exNN/injected/*.json`을 모두 읽어 `{ state, expect: {target, rule}[] }`로 파싱하고, `runAll` 뒤 기대한 `(target, rule)`마다 그 대상 `status === "red"`이고 `reasons`에 그 `rule`이 있는지 확인한다
    - 범주는 파일 이름 앞부분으로 센다: `r1-`, `num-swap-`·`num-clause-`·`num-drop-`, `neg-memo-`·`neg-back-`. 이 Story에서는 `r1` 범주 10개 이상을 확인한다
    - 각 주입 상태가 같은 예시의 `clean.json`과 다른지 확인한다
  - [x] T12.2 — Add ten or more r1-*.json cases across examples
    - 메모에 없는 내용을 정리 문장으로 더하고 근거 줄을 빈 배열·범위 밖 번호·공백 줄로 둔다. 최소 5개 예시에 나눠 둔다
- **Completion Criteria**:
  - [x] `fixtures/examples/ex*/injected/r1-*.json`이 10개 이상이고 5개 이상 예시에 걸쳐 있다
  - [x] `npx vitest run fixtures/examples/check.injected.test.ts` 통과 — 주입한 R1 오류 100% 빨강
  - [x] Story 11의 원본 빨강 0 테스트가 계속 통과한다
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Notes**:
  - 추천안으로 정한 사항(판단 지시): 주입 문장은 id `x-r1`의 `free` 문장으로 `sentences` 끝에 붙인다. 테스트는 기대한 대상 외 빨강이 없는지도 확인한다. r1 12건(ex01~ex06 각 2건): 빈 배열 4, 범위 밖 번호 4(경계값 `[줄 수]`와 혼합 `[0, 99]`), 공백 줄 4. 범주 표는 세부 유형 목록(`SUBTYPES`)이고 범주는 첫 `-` 앞부분, 집계는 `stats(pred)` — S13·S14는 단정만 더한다
  - 리뷰 반영: ex01 범위 밖 사례가 메모 줄을 바꿔 쓴 문장(«짠 음식은 줄이세요.»)이라 메모와 무관한 «자기 전에 가벼운 스트레칭을 하세요.»로 바꿨다(`r1-out-of-range-stretch.json`)
  - 남긴 권고(S13 전 검토 대상): ① 주입 파일이 `clean.json` 전체를 복사해(파일당 190~277줄) 원본 변경 시 사본이 어긋날 수 있다 — 바뀐 문장만 담고 로더가 원본에 덧씌우는(upsert) 형식이 대안이나 T12.1의 `{ state, expect }` 계약을 바꾸므로 보류. ② `InjectedSchema`·`loadInjected`·`listInjected`를 `checkFixtures.ts`로 옮기기, `targetKey`를 `src/check/state.ts`에서 export해 사본 제거. ③ 공백 줄 사례는 모두 메모 끝 줄바꿈 뒤의 빈 줄이다(중간 빈 줄·공백만 있는 줄은 메모를 바꿔야 해서 엔진 단위 테스트에 맡김)
- **Done**: 898e115d70147fc353fbb578367588cfc4fcae71
- **Commit**: `test(fixtures): 근거 없는 문장 오류 주입 사례 추가`

### [x] Story 13: 오류 주입 판 — 숫자 변경
- **Type**: tdd
- **Goal**: 숫자 변경(값 뒤바뀜·한 줄 안 구절 뒤바뀜·숫자 누락) 주입 사례 10개 이상을 더한다(C5 둘째 범주).
- **Tasks**:
  - [x] T13.1 — Extend injected test to require ten number cases and each subtype
    - `num-*` 합계 10개 이상, `num-swap`·`num-clause`·`num-drop` 각 3개 이상
  - [x] T13.2 — Add num-swap cases for swapped values in organize or back-translation
    - 예: «1회 2정, 하루 3회» → «1회 3정, 하루 2회»(정리 단계 R2m, 역번역 R2b), 다른 값으로 바뀐 번역문(R2t)
  - [x] T13.3 — Add num-clause cases for swapped clauses within one memo line
    - 예: ex03 «욕조 목욕은 2주간», «격한 운동은 2주간 금지»·ex09 «6주간 운전…»처럼 한 줄 안 구절의 숫자를 서로 바꾼 정리 문장(R2m)
  - [x] T13.4 — Add num-drop cases for dropped numbers
    - 예: «3일 후부터 샤워» → «샤워해도 됩니다», «38도 이상» → «열이 나면»(R2m), 역번역에서 숫자가 빠진 경우(R2b)
- **Completion Criteria**:
  - [x] `fixtures/examples/ex*/injected/num-*.json`이 10개 이상이고 `num-swap`·`num-clause`·`num-drop` 각 3개 이상이다
  - [x] `npx vitest run fixtures/examples/check.injected.test.ts` 통과 — 주입한 숫자 오류 100% 빨강
  - [x] Story 11의 원본 빨강 0 테스트가 계속 통과한다
  - [x] `npm run lint`·`npm run typecheck` 통과
- **Notes** (구현 중 결정, 판단 지시에 따라 추천안으로 정함):
  - num 16건(ex01~ex10 전부): num-swap 6(정리 R2m 2·역번역 R2b 2·번역 R2t 2), num-clause 3(ex03 두 줄·ex06, 모두 R2m), num-drop 7(R2m 3·R2b 3·R2t 1). S12 계약(`clean.json` 전체 사본, 대상 문장 하나, 기대 대상 하나)을 따랐다.
  - 정리 단계(R2m) 사례는 번역·역번역도 틀린 한국어에 맞춰 고쳐 R2m만 빨강이 되게 했다(AI 정리가 틀리고 번역은 충실한 상황).
  - 리뷰 반영: ex04 «하루 3번 20분씩»은 한 구절이라 `num-clause-ice` → `num-swap-organize-ice`로 이름을 바꿨다. num-swap은 "한 구절 안 값 뒤바뀜 또는 다른 값으로 바뀜"으로 정의(테스트 주석). simplify: num 세부 유형 목록을 `SUBTYPES`에서 파생.
  - 남긴 권고(선택): 파일명의 단계 표기(organize/translated/back)와 기대 규칙(R2m/R2t/R2b)의 일치, 대상 사유가 숫자 규칙에만 국한되는지는 단정하지 않는다. 한 구절뿐인 메모 줄(ex09 «6주간 운전…»)은 num-clause로 쓸 수 없다. 재시험 명령 `npx vitest run fixtures/examples/check.clean.test.ts`(완료 기준 리터럴 아님)는 승인 질문 없이 실행.
- **Done**: ee0ba6fa47968eec5099ee7760cf8cb2676d9a06
- **Commit**: `test(fixtures): 숫자 변경 오류 주입 사례 추가`

### [x] Story 14: 오류 주입 판 — 금지 표현 반전
- **Type**: tdd
- **Goal**: 금지 표현 반전(정리 단계·지시별) 주입 사례 10개 이상을 더하고, 세 범주 전체에서 주입 오류 100% 빨강을 고정한다(C5 셋째 범주와 전체 기준).
- **Tasks**:
  - [x] T14.1 — Extend injected test to require ten negation cases and totals
    - `neg-*` 합계 10개 이상, `neg-memo`·`neg-back` 각 4개 이상. 세 범주(`r1`·`num`·`neg`) 각 10개 이상, 전체 30개 이상
  - [x] T14.2 — Add neg-memo cases reversing prohibition at organize stage
    - 예: ex04 «운전은 하지 마세요» → «운전하세요», ex07 «술은 마시지 마세요» → «술을 드세요», ex10 «30분 동안 다른 음식은 드시지 마세요» → «30분 동안 다른 음식을 드세요»(R3m)
  - [x] T14.3 — Add neg-back cases reversing per-instruction in back-translation
    - 예: «샤워하지 말고, 걷기는 하세요» → 역번역 «샤워하고, 걷기는 하지 마세요», 금지 구절이 역번역에서 사라진 경우(R3b)
- **Completion Criteria**:
  - [x] `fixtures/examples/ex*/injected/neg-*.json`이 10개 이상이고 `neg-memo`·`neg-back` 각 4개 이상이다
  - [x] 주입 판 전체가 30개 이상이고 범주 3개 각각 10개 이상인 테스트가 있다
  - [x] `npx vitest run fixtures/examples/check.injected.test.ts` 통과 — 주입한 오류 전체 100% 빨강
  - [x] Story 11의 원본 빨강 0 테스트가 계속 통과한다
  - [x] `npm test`(커버리지 80% 이상)·`npm run lint`·`npm run typecheck`·`npm run build` 통과
- **Notes**:
  - neg 14건(ex08 제외 9개 예시): neg-memo 6(R3m, S13처럼 번역·역번역도 틀린 한국어에 맞춤 — ex06은 허용→금지 방향), neg-back 8(R3b, 역번역만 바꿈 — 구절별 부분 반전 `partial` 2, 반전 `flip`·문장 반전 5, 숫자 없는 금지 구절 소실 `drop` 1). 전체 주입 판 42건(r1 12·num 16·neg 14)
  - 엔진이 놓친 금지 반전(사용자 결정: S14는 지금 결과로 커밋, 엔진 수정은 오케스트레이터가 별도 Story로 추가): 마침표로 이은 두 문장이 한 `free` 문장에 있으면 `splitClauses`가 마침표에서 나누지 않아 문장별 반전이 통과한다(ex03 m1 역번역 R3b·정리 R3m 재현 2건). 재현 파일은 주입 판에서 빼고 오케스트레이터가 `docs/_local/active/medi-clear-check-engine/repro-s15/`에 보관했다
  - 리뷰 반영: 파일별 테스트에 "neg 대상의 빨강 사유는 R3m·R3b뿐"(`statusOf`로 빨강 판정) 단정을 더해 숫자 오류가 섞인 사례를 막는다. 이에 따라 ex09 역번역은 숫자를 짝지어지는 구절에만 두고(«6주»를 두 구절에 넣으면 "역번역에 생긴 숫자" R2b), 숫자까지 지워지던 ex03 `neg-back-drop-bath`는 숫자 없는 ex07 `neg-back-drop-stop`(«임의로 끊지 마세요» 소실)으로 바꿨다. 이름이 내용과 다른 파일을 `partial`·`flip`으로 바꿨다. ex04 역번역 «목발을 짚지 마세요. … 실으세요.»는 Y7(G16)이라 쓰지 않았다
  - 남긴 권고(선택): 세부 유형→규칙 표 하나로 r1·num·neg 기대 규칙 검사를 합치고, 대상 빨강 사유 ⊆ 기대 규칙 검사를 전 범주로 넓히기. 재시험의 `check.clean.test.ts`는 완료 기준 리터럴이 아니라 승인 질문 후 실행
- **Done**: de9addfe7f00ca2f8bd24acca57f9efb0a951f29
- **Commit**: `test(fixtures): 금지 표현 반전 오류 주입 사례 추가`

### [x] Story 15: 문장 끝 구절 나누기와 금지 반전 재현 사례 복귀
- **Type**: tdd
- **Goal**: `splitClauses`가 문장 끝에서도 구절을 나누게 해(spec §3.3 개정, G19) 마침표로 이은 두 지시의 금지 반전을 R3m·R3b 빨강으로 잡고, S14가 보관한 재현 2건을 주입 판에 넣는다.
- **Tasks**:
  - [x] T15.1 — Write tests for splitting on sentence endings in splitClauses
    - «샤워해도 됩니다. 욕조 목욕은 하지 마세요.» → 2구절, «괜찮나요? 아니요» → 2구절, 글 끝 «.» 처리, 소수점 «38.5도» → 나누지 않음, «.» 뒤에 공백이 없으면 나누지 않음
  - [x] T15.2 — Implement sentence-ending separators in src/check/clauses.ts
  - [x] T15.3 — Restore the two repro cases into ex03/injected
    - `docs/_local/active/medi-clear-check-engine/repro-s15/neg-back-swap-shower.json`·`neg-memo-shower.json`을 `fixtures/examples/ex03/injected/`로 옮기고 기대 규칙(R3b·R3m)대로 빨강인지 확인한다
  - [x] T15.4 — Re-run clean and injected suites and fix false reds in the engine
    - 원본 10건 빨강 0과 주입 판 전체 100% 빨강을 유지한다. 거짓 빨강이 나오면 픽스처 문장 뜻을 바꾸지 않고 엔진을 고친다. S11 Notes의 "마침표 미분리 거짓 빨강" 사례가 풀리는지 확인해 Notes에 적는다
- **Completion Criteria**:
  - [x] `npx vitest run src/check/clauses.test.ts` 통과, 문장 끝 나누기 사례(소수점 제외 포함)가 있다
  - [x] `fixtures/examples/ex03/injected/neg-back-swap-shower.json`·`neg-memo-shower.json`이 있고 `npx vitest run fixtures/examples/check.injected.test.ts` 통과(주입 판 전체 100% 빨강)
  - [x] `npx vitest run fixtures/examples/check.clean.test.ts` 통과 — 원본 10건 빨강 0
  - [x] `npm test`(커버리지 80% 이상)·`npm run lint`·`npm run typecheck`·`npm run build` 통과
- **Notes**:
  - 구분자: «.»·«?»·«!»(연달아 쓴 것 포함)는 뒤에 공백·줄바꿈이 오거나 글이 끝날 때만 나누고(«38.5도»·«Dr.Kim»은 안 나눔), 중국어 «。»는 항상 나눈다. 문장 끝 부호는 구절에서 버린다(토큰·금지 판정 불변을 테스트로 확인). 재현 2건은 내용 변경 없이 ex03 주입 판에 넣었다(R3b·R3m 빨강, 주입 판 44건)
  - S11 Notes의 "마침표 미분리 거짓 빨강"은 풀렸다: ex07 m1을 «… 드세요.»와 NO_STOP 문장으로 나누면 예전 분리기는 R3m 3건, 새 분리기는 빨강 0
  - 리뷰가 찾은 회귀 — 구절이 늘어 G16 ambiguous가 넓어지면서, 공유 토큰 없이 두 문장의 숫자를 서로 바꾼 역번역(«3일간 샤워하지 마세요. 7일 후 외래에 오세요.» ↔ «7일간 씻지 마세요. 3일 후 병원에 방문하세요.»)이 R2b 빨강에서 Y7 노랑으로 내려갔다(2026-12-10 사용자 결정: S15에서 수정). `ClausePairing.ambiguousGroups`(판단별 `{left, right}` 묶음)를 더하고, R2b·R2m은 `right`가 있는 묶음을 짝과 같은 비교로 대조해 다르면 빨강을 낸다(Y7은 유지). 오른쪽 동점 후보가 갈려 `right`가 빈 묶음은 대조하지 않는다 — 처음 구현에서 이를 대조해 R2m 거짓 빨강이 난 것을 재리뷰가 잡아 고쳤다. `ambiguous` 평면 목록은 Y7용으로 유지
  - 남은 위험(Story 15 이전부터, 회귀 아님): 메모 쪽 동점 후보가 갈려 `right`가 빈 묶음이 되면 메모에 없는 숫자도 R2m에서 Y7로만 끝난다(메모 «샤워 금지, 샤워 허용» / 정리 «3일간 샤워하지 마세요»). R2b는 R2t가 받친다. 번호 목록 «1. 샤워 금지 2. 운동 금지»는 번호가 앞 구절에 붙고, «e.g. »·«No. 3»처럼 공백이 뒤따르는 약어도 나뉜다(한국어 메모에서는 드묾)
  - simplify 정리에서 건너뛴 것: `ambiguous` 필드 제거(공개 필드·기존 테스트 유지), 짝과 묶음을 한 비교 목록으로 합치기와 R2m·R2b 비교 함수 통합(범위 큰 리팩터), G16 묶음을 순서 짝으로 바꾸는 대안(판정이 더 엄격해져 동작이 바뀜)
- **Done**: a4930ba657575cd4d533932cfeb50f63faa7dac1
- **Commit**: `fix(check): 문장 끝에서도 구절을 나눠 금지 반전을 판정`
