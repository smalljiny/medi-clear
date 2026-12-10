# MediClear Check Engine

> 정리·번역된 문장과 약 표 행을 AI 없이 코드로 검사해 빨강·노랑·통과로 판정하고, 고친 대상만 다시 검사하며, 출력 잠금을 계산하는 순수 함수 모듈 `src/check/`와 오류 주입 판을 제공한다.

## Overview

판정은 전부 규칙 기반 코드가 한다. 모든 함수는 AI·네트워크·시각에 의존하지 않고 입력 `state`를 바꾸지 않으며 새 객체를 돌려준다. 처리 순서(언제 단계 B를 부르는지)·AI 호출·재시도는 정리·번역 API 토픽이, 화면 표시와 안내 문구는 화면 토픽이 맡는다. 이 모듈의 함수만 부르고 판정 로직은 갖지 않는다.

| 기능 | 진입 함수 | 하는 일 |
|------|-----------|---------|
| 단계 A | `checkStageA` | 같은 검수 문장 합치기, 메모 근거 문장(R1·R2m·R3m·Y7), 약 표 행(R4·Y1~Y4·Y6) 판정 |
| 단계 B | `checkStageB` | 번역이 필요한 `free` 문장 하나를 번역문·역번역과 비교(R2t·R2b·R3b·Y7·Y5) |
| 다시 검사 | `recheck` | [고치기]·[빼기]·[되돌리기]로 바뀐 대상만 다시 판정하고 확인 상태를 되돌림 |
| 출력 잠금 | `computeLock` | `BookletCheck`(잠금 여부·이유·없는 틀 ID) 계산 |
| 오류 주입 판 | `fixtures/examples` | 주입한 오류 45건은 100% 빨강이고 잠금까지 이어지며, 원본 10건은 빨강 0 |

`Sentence`·`Medication`·`BookletInput`·`CheckResult`·`BookletCheck`·`Reason`·`RuleId`·`Status` 타입과 `loadPhrases`·`phraseText`·`lookupIngredient`·`fillDose`는 foundation 문서를 따른다(`docs/specs/medi-clear-foundation.md`). 이 문서는 그 계약을 바꾸지 않고 판정 규칙만 정한다.

## Structure / Schema

### 모듈

| 파일 | 공개 API(요약) | 역할 |
|------|----------------|------|
| `src/check/numbers.ts` | `extractKo`, `extractKoClauses`, `extractKoWithUnits`, `extractForeignValues`, `extractValues`, `normalizeDigits`, `parseHanNumeral`, `sameByCategory`, `sameMultiset`, `byCategory`, `hasNumbers`, `NUMBER_CATEGORIES` | 숫자 정규화, 한국어 (항목, 값) 추출, 외국어 값 추출, 항목별 비교 |
| `src/check/clauses.ts` | `splitClauses`, `splitClauseUnits`, `pairClauses`, `tokens`, `isBareNounPhrase`, `comparePairProhibition`, `uncertainTexts` | 구절 나누기, 비교용 토큰, 구절 짝짓기 |
| `src/check/negation.ts` | `isProhibition`, `createProhibitionJudge`, `cachedJudge`, `ProhibitionResult` | 구절의 금지 여부 판정 |
| `src/data/negation.ko.json` | (데이터) | 금지 표지·예외 목록 |
| `src/check/state.ts` | `CheckStateSchema`, `ChangeSchema`, `MedFieldsSchema`, `statusOf`, `upsertResults`, `syncSentence(s)`, `guardRule`, `dedupeReasons`, `isBlank`, `memoize` | 상태·변경 스키마, 등급 계산, 공통 도우미 |
| `src/check/stageA.ts` | `checkStageA`, `checkSentenceA`, `checkMedA`, `sentenceResult`, `keptStageBReasons`, `phraseKoLookup` | 단계 A 규칙 |
| `src/check/stageB.ts` | `checkStageB`, `isStageBReason`, `Y5_FORWARD` | 단계 B 규칙 |
| `src/check/recheck.ts` | `recheck` | 다시 검사 |
| `src/check/lock.ts` | `computeLock` | 출력 잠금 |
| `src/check/index.ts` | 아래 공개 API | 후속 토픽이 import하는 유일한 진입점 |

### 공개 API (`src/check/index.ts`)

후속 토픽은 이 파일에서만 import한다.

```ts
checkStageA(state: CheckState, options?: StageAOptions): { state: CheckState; results: CheckResult[] }
checkStageB(state: CheckState, sentenceId: string, options?: StageBOptions): { state: CheckState; results: CheckResult[] }
recheck(state: CheckState, change: Change, options?: StageAOptions): RecheckOutput
computeLock(state: CheckState, phrases?: LoadPhrasesResult): BookletCheck

interface RecheckOutput { readonly state: CheckState; readonly results: CheckResult[] }
interface StageAOptions {
  readonly judge?: ProhibitionJudge                                  // 기본: 번들 금지 표지
  readonly phraseKo?: (code: string) => string | undefined           // 기본: phraseText('ko', code)
  readonly lookupIngredient?: (med: Medication) => IngredientLookupResult  // 기본: 번들 사전
}
interface StageBOptions { readonly judge?: ProhibitionJudge }
```

그 밖의 공개 값은 `CheckStateSchema`·`CheckState`, `ChangeSchema`·`Change`다. `phrases` 인자의 기본값은 `loadPhrases()`이고 테스트는 깨진 결과를 주입한다.

### 검사 상태 (`CheckState`)

| 필드 | 형태 | 내용 |
|------|------|------|
| `input` | `BookletInput` | 입력(언어·메모·약 표·체크 코드·병동 전화) |
| `sentences` | `Sentence[]` | 정리·번역·역번역 결과가 채워진 문장. `status`·`reasons`는 `results`와 같은 값으로 맞춘다 |
| `removed` | `{ id: string, uncheckedCode?: string }[]` | 뺀 문장. 문장은 `sentences`에 남고 이 목록으로만 제외된다. 체크한 코드의 문장을 뺄 때 해제한 코드를 `uncheckedCode`에 둔다 |
| `results` | `CheckResult[]` | 대상별 최신 결과 전체. 같은 대상의 이전 결과는 제자리에서 교체하고 없던 대상은 뒤에 붙는다 |

- **불변**: 모든 함수는 입력을 바꾸지 않는다. 바뀔 게 없으면 입력 `state`를 그대로 돌려주기도 한다.
- 반환값 `results`는 함수마다 범위가 다르다(아래 표). `state.results`는 항상 전체 목록이다.

| 함수 | 반환 `results` |
|------|----------------|
| `checkStageA` | `removed`를 뺀 모든 문장과 모든 약 표 행 |
| `checkStageB` | 그 문장 하나(검사 대상이 아니면 `[]`) |
| `recheck` | 이번 호출이 다시 계산한 결과만(`remove`·`restore`는 `[]`) |

### 변경 (`Change`)

```ts
type Change =
  | { kind: 'sentence'; id: string; ko?: string; evidenceLines?: number[]; code?: string }
  | { kind: 'memoLine'; line: number; text: string }
  | { kind: 'med'; index: number; fields: Partial<Pick<Medication,
      'productName' | 'dose' | 'unitCode' | 'frequency' | 'slots' | 'days' | 'freeText'>> }
  | { kind: 'remove'; id: string }
  | { kind: 'restore'; id: string }
```

### 규칙 표

문장의 `status`는 `reasons` 중 가장 높은 등급이다: 빨강 규칙이 하나라도 있으면 `red`, 사유가 있으면 `yellow`, 사유가 없으면 `phrase`(`kind`가 `phrase`·`dose`) 또는 `pass`(그 밖과 약 표 행). `DATA`는 `red`로 센다.

| 규칙 | 등급 | 대상 | 단계 | 내용 |
|------|------|------|------|------|
| R1 | 빨강 | `memo` 근거 문장(치환된 `phrase` 포함) | A | 근거 메모 줄이 없음·범위 밖 번호·빈 줄 |
| R2m | 빨강 | `memo` 근거 문장 | A | 메모↔최종 한국어 숫자 다름 |
| R3m | 빨강 | `memo` 근거 문장 | A | 메모↔최종 한국어 금지 표현 반전, 메모에 없는 금지 지시 |
| R2t | 빨강 | `free` 문장(번역문 있음) | B | 최종 한국어↔번역문 숫자 값 다중집합 다름 |
| R2b | 빨강 | `free` 문장(역번역 있음) | B | 최종 한국어↔역번역 숫자 다름(구절 짝 단위, 순서 포함) |
| R3b | 빨강 | `free` 문장(역번역 있음) | B | 최종 한국어↔역번역 금지 표현 반전·사라짐·생김 |
| R4 | 빨강 | `source`가 `pdf`·`text`인 약 표 행 | A | 1회량·횟수·일수가 원문 글자에 없음 |
| DATA | 빨강(잠금의 `red`에는 세지 않음) | 문장·약 표 행 | 잠금 계산 | 쓰는 틀이 언어 파일에 없음 |
| Y1 | 노랑 | 약 표 행 | A | 빈 칸 |
| Y2 | 노랑 | 약 표 행 | A | 횟수 1~4 밖, 일수 1~90 밖 |
| Y3 | 노랑 | 약 표 행 | A | 시간 칸 수 ≠ 횟수, 같은 칸 중복, 기본 칸 배치(`slotsDefaulted`) |
| Y4 | 노랑 | 약 표 행 | A | 성분 사전에 없는 약 |
| Y5 | 노랑 | `free` 문장 | B | 번역·역번역 없음 |
| Y6 | 노랑 | 약 표 행 | A | 자유 용법(`irregular`) |
| Y7 | 노랑 | `memo` 근거·`free` 문장 | A·B | 짝 모호, 짝 없는 구절, 나열의 금지 여부 불명 |
| EXC | 노랑 | 전체 | A·B | 검사 중 예외, 정규화할 수 없는 숫자, 금지 표지 데이터 오류, 원문 없음 |

`checked`·`prescription` 근거 문장은 AI를 거치지 않으므로 R1·R2m·R3m 대상이 아니다. 복용 틀의 숫자는 약 표에서만 오고 약 표 행은 R4·Y1~Y6으로 검사한다.

단계 B 사유는 `field`를 `translated` 또는 `backTranslated`로 달아 단계 A 사유와 구분한다(`isStageBReason`). R2t·Y5(번역 없음)·EXC(R2t)는 `translated`, 나머지는 `backTranslated`다. 약 표 행 사유의 `field`는 R4·Y2에서 해당 필드 이름(`dose`·`frequency`·`days`)이다.

### 금지 표지 데이터 (`src/data/negation.ko.json`)

| 키 | 형식 | 현재 값 | 맞추는 방식 |
|----|------|---------|-------------|
| `markers` | 공백이 아닌 글자가 있는 문자열 1개 이상 | 34개 | 공백을 모두 지운 구절에서 포함 여부(`X`·`x`·`×`·`지 마`는 아래 별도 규칙) |
| `exceptions` | 같은 형식, 빈 배열 허용 | 18개 | 공백을 무시하는 정규식. 맞은 구간을 표지 검사 전에 지움 |
| `wordMarkers` | 한글 낱말, 기본 `[]` | `금주`·`금연`·`금식` | 어절 앞(바로 앞이 한글이 아님)에서만 |
| `wordExceptions` | 한글 낱말, 기본 `[]` | `지금`·`조금`·`방금`·`소금` | 어절 앞에서만 지움. 바로 뒤에 `지하합주연식` 중 한 글자가 붙으면 예외로 보지 않음 |

`markers` 구성: 기호 `X`·`✕`·`×`·`x`, `금지`·`말기`·`금물`·`금하`·`금합`·`삼가`, 활용형 `하지 마`·`하지 말`·`지 말`·`지 마`·`지 마십시오`·`마세요`·`말고`·`안 됨`·`안 됩니다`·`안 돼`·`면 안 되`·`피하`·`피할`·`피해`, `않도록`·`않게` 뒤의 `하`·`해`·`주의`·`조심`·`유의`. `exceptions` 구성: `잊지 마/말`·`걱정하지 마/말`·`걱정 마`·`놀라지 마/말`·`빼먹지 마/말`·`잊지 않도록/않게`·`빼먹지 않도록/않게`, 피하(皮下) `피하에`·`피하로`·`피하 주사`·`피하 지방`·`피하 조직`.

### 오류 주입 판 파일

| 경로 | 내용 |
|------|------|
| `fixtures/examples/exNN/clean.json` | 원본 상태(`CheckState`). 예시 메모·약 표(foundation)에 정리·번역·역번역 결과를 손으로 채운 것(실제 AI 응답을 쓰지 않음). `ex01`~`ex10` |
| `fixtures/examples/exNN/injected/<세부유형>-<설명>.json` | `{ state: CheckState, expect: { target: CheckTarget, rule: RuleId }[] }`. 원본에 오류 하나를 넣은 상태와 기대 `(대상, 규칙)` |
| `fixtures/examples/checkFixtures.ts` | `loadState`·`loadClean`·`runAll`·`CLEAN_IDS`·`needsStageB` 공통 도우미 |
| `fixtures/examples/check.clean.test.ts` | 원본 10건 검증 |
| `fixtures/examples/check.injected.test.ts` | 주입 판 검증 |

세부 유형은 파일 이름 앞부분(`r1-`·`num-swap-`·`num-clause-`·`num-drop-`·`neg-memo-`·`neg-back-`)이고, 범주는 세부 유형의 첫 `-` 앞(`r1`·`num`·`neg`)이다. 접두어가 없는 파일은 테스트가 실패시킨다.

| 범주 | 세부 유형 | 건수 | 넣은 오류 |
|------|-----------|------|-----------|
| `r1` | `r1` | 12 | 근거 줄 없음(빈 `lines`)·범위 밖 번호·공백 줄 (ex01~06) |
| `num` | `num-swap` | 6 | 한 구절 안 값 뒤바뀜 또는 다른 값으로 바뀜 |
| | `num-clause` | 3 | 한 메모 줄의 구절 사이 숫자 맞바꿈 |
| | `num-drop` | 7 | 숫자 누락 |
| `neg` | `neg-memo` | 8 | 정리 단계 금지 반전(R3m) |
| | `neg-back` | 9 | 역번역 단계 금지 반전·사라짐(R3b) |

합계 45건(r1 12, num 16, neg 17)이고 예시 `ex01`~`ex10`에 걸쳐 있다.

## Behavior

### 최종 한국어와 같은 검수 문장 합치기

- **최종 한국어**: `kind`가 `phrase`이고 `code`가 있으면 `phraseText('ko', code)`(`options.phraseKo`로 바꿀 수 있음), 없으면 `sentence.ko`. 모든 한국어 검사는 최종 한국어로 한다.
- **같은 검수 문장 합치기**(`checkStageA` 맨 앞): `removed`가 아닌 `memo` 근거 문장의 `code`와 같은 `code`의 `checked` 근거 문장을 `state.sentences`에서 뺀다. `memo` 문장만 남아 단계 A 검사를 받는다. `removed`인 `memo` 문장은 짝으로 쓰지 않고, `removed`인 `checked` 문장은 지우지 않는다. 체크 표시는 문장 필드가 아니라 `input.checkedCodes`로 정하므로 `checkedCodes`는 건드리지 않는다.
- 합쳐져 빠진 문장의 이전 결과는 `state.results`에 남지 않는다.

### 숫자 추출 (`numbers.ts`)

**정규화**: 모든 `\p{Nd}` 숫자(태국·전각 등)를 ASCII 숫자로 바꾼다. 아라비아 숫자는 천 단위 쉼표(`1,000`)와 소수(`38.5`)를 읽고, 쉼표·앞 0·소수 끝 0을 지운 글자(`canonicalNumber`)로 비교한다. 한자 숫자는 `一二两三四五六七八九十`로 1~99만 읽는다(`十`·`十五`·`二十`·`二十三`). `零`·`百`·`千`·`万`, 로마 숫자(`\p{Nl}`), 틀에 맞지 않는 연속은 정규화 불가(`null`)다.

**한국어 항목 7종** — 숫자 바로 뒤 글자(공백 허용, 소문자 비교)로 정한다. 긴 단위부터 맞춘다(`시간` > `시`, `개월` > `월`).

| 항목 | 단위 | 비고 |
|------|------|------|
| `dose` | `mg`·`ml`·`g`·`정`·`알`·`캡슐`·`포`·`방울` | |
| `count` | `회`·`번` | «1회 2정»의 «1회»도 횟수 1 |
| `duration` | `일`·`주`·`개월`·`시간` | |
| `temperature` | `도`·`°c`·`℃` | |
| `time` | `시`·`분` 단위, `HH:MM`, `N시 M분`·`N시` | 값은 `HH:MM` 하나 |
| `date` | `M월 D일` | 값은 `M-D` |
| `other` | 단위 없음, 단위가 아닌 낱말(`정도`) | |

- **시각**: `N시 M분`·`N시`(바로 뒤가 `간`이면 «시간»이라 제외)·`HH:MM`을 값 하나 `HH:MM`으로 센다(«9시» → `09:00`, «9:30»·«9시 30분» → `09:30`). «30분 동안»처럼 `M분` 단독은 시각이 아니라 `time` 단위 숫자 갈래가 맡는다.
- **범위**: 앞 숫자가 `other`이고 사이가 `~`·`∼`·`〜`·`-`·`–`뿐이면 앞 숫자는 뒤 숫자의 항목과 단위를 따른다(«1~2정» → 둘 다 `dose`).
- 한국어 문장의 한자·로마 숫자는 항목을 정할 수 없으므로 정규화 불가 글자(`unparsable`)로 모은다.
- `extractKoClauses(clauses)`는 구절마다 따로 뽑아 순서대로 잇는다(구절 경계에서 숫자와 단위가 섞이지 않게). `extractKoWithUnits`는 항목에 숫자 뒤 단위를 더해 R4에 쓴다.

**외국어** (`extractForeignValues(text, lang)`) — 단위를 판별하지 않고 값만 등장 순서로 뽑는다.

| 언어 | 규칙 |
|------|------|
| 공통 | 아라비아 숫자·`HH:MM`을 값으로. 한자 숫자는 바로 뒤에 수량 단위(`小时`·`毫克`·`毫升`·`次片粒天日周个克度点分岁包滴月号`)가 올 때만 값으로 센다(`一起`·`一下`는 숫자가 아님, `一点`·`十分`도 제외). 정규화 불가 숫자는 `unparsable` |
| `vi` | 점 뒤 정확히 3자리(묶음은 0이 아닌 1~3자리로 시작)는 천 단위(`1.000` → `1000`), 쉼표 뒤 1~2자리는 소수점(`38,5` → `38.5`) |
| `zh` | `一`이 `第一`이거나 뒤에 `天`·`日`·`周`·`个月`가 붙으면 «선택 값»(`optional`)이다. 비교 상대에 남은 같은 값이 있으면 짝지어 소비하고 없으면 버린다. `一次`·`一片` 등의 `一`은 필수 값 1 |

### 구절 나누기 (`clauses.ts`)

`splitClauseUnits(sentence, isProhibited)`는 문장을 구절(`{ text, uncertain }`)로 나눈다. 빈 구절은 버린다.

1. **문장 끝**: `.`·`?`·`!`(연달아 쓴 것 포함)은 뒤에 공백이나 글 끝이 올 때만, `。`는 항상 나눈다(`38.5`·`Dr.Kim`은 나누지 않음). 문장 끝 부호는 구절에 남기지 않는다.
2. **구분자**: `;`, 숫자 사이가 아닌 `,`·`/`(`1,000`·`1/2`는 숫자 표기라 나누지 않음).
3. **어절**: 어절 `그리고`, 그리고 뒤에 어절이 이어지는 어절 끝 `고`(연결 어미). 연결 어미인지 따지지 않고 나눈다(«최고 »·«참고 »도).
4. **서술어를 공유하는 나열 합치기**(`mergeBareNouns`): 한 문장 안에서 뒤에서부터 보며, 바로 뒤 구절(이미 합친 것 포함)이 금지이고 앞 구절이 맨 명사구(`isBareNounPhrase`)이면 `앞, 뒤`로 이어 한 구절로 둔다(«음주, 흡연 금지»). 뒤 구절이 허용이면 합치지 않는다(«샤워, 목욕 가능»). 문장 끝을 넘어서는 붙이지 않고 마지막 구절은 그대로 둔다.

**맨 명사구**: (a) 어절 하나이고 그 어절이 맨 명사 어절이거나, (b) 어절이 둘 이상이고 마지막 어절이 나열 조사(`은`·`는`·`과`·`와`·`도`·`랑`·`이랑`, 받침 조건 포함)로 끝나며 조사를 뗀 줄기와 나머지 어절이 모두 맨 명사 어절이다. `하고`·`이`·`가`는 동사·부사(«샤워하고»·«많이»)와 겹쳐 나열 조사로 보지 않는다. **맨 명사 어절**은 한글 음절로만 이루어지고, 서술어·어미 끝 글자(`다요음함됨임것고지면서라오게며니데까죠자야해돼줘`)나 `말기`·`거나`·`으나`로 끝나지 않고(`달리기`·`사우나`는 허용), 서술성 낱말(`금지`·`가능`·`복용` 등 목록)이 없으며 `안`·`못`이 아니다.

**금지 여부 불명(`uncertain`)**: 합치지 않은 구절이 조사 없는 여러 어절 명사 구절(«짠 음식»·«샤워 오케이»; 모든 어절이 맨 명사 어절이고 금지 표지가 없음)이고 바로 뒤 구절이 금지이면 `uncertain: true`다. 술어를 함께 쓰는 나열(금지)인지 허용 서술어를 쓴 구절(허용)인지 구조로 가릴 수 없기 때문이다.

### 구절 짝짓기 (`pairClauses`)

**비교용 토큰**(`tokens`): 공백·`,`·`/`·`;`·`.`으로 어절을 나누고, 한글·영문 묶음마다 만든다. 숫자 묶음과 숫자 바로 뒤 묶음(단위)은 버린다. 한글은 조사·어미를 가장 긴 것부터 더 맞는 것이 없을 때까지 반복해 자르고(`샤워하지마세요` → `샤워`), 두 글자 이상만 남긴다. 기간·빈도·서술어 불용어(`동안`·`하루`·`금지` 등)는 뺀다. 영문은 소문자이고 두 글자 이상만 쓴다. 등장 순서대로 중복 없이 모은다.

**짝짓기 순서**

1. **점수 짝짓기**: 공유 토큰 수가 0보다 큰 (왼쪽, 오른쪽) 후보를 점수 내림차순(같으면 왼쪽·오른쪽 순서가 빠른 쪽)으로 1:1로 고른다. 고를 때 남은 후보 중 같은 점수의 상대가 둘 이상이고 그 금지 여부가 서로 다르면 판정하지 않고 모호(`ambiguous`)로 둔다. 오른쪽 후보끼리 갈리면 왼쪽만 소비하고(오른쪽은 다른 짝에 쓰일 수 있음), 왼쪽 후보끼리 갈리면 그 오른쪽 구절도 소비한다.
2. **순서 짝짓기**: 남은 구절을 같은 순서로 짝짓는다(공유 토큰이 없는 구절 포함). 짝지을 구절이 양쪽 모두 2개 이상이고, 왼쪽 금지 여부가 섞여 있고, 양쪽 금지 구절 수가 같으면 짝짓지 않고 모호로 둔다(«라면 금지, 사과 허용» ↔ «사과 금지, 라면 허용»). 금지 구절 수가 다르면 어떻게 짝지어도 반전이 생기므로 순서대로 짝지어 반전을 드러낸다.
3. 그래도 남은 구절은 짝 없는 왼쪽(`unpairedLeft`)·오른쪽(`unpairedRight`)이다.

반환 `ClausePairing`: `pairs`(왼쪽 순서), `ambiguous`(왼쪽 구절), `ambiguousGroups`(판단별 `{ left, right }`, 첫 왼쪽 구절 순서; `right`가 빈 묶음은 대조할 상대가 없음), `unpairedLeft`, `unpairedRight`. 왼쪽은 최종 한국어, 오른쪽은 메모(단계 A) 또는 역번역(단계 B)이다.

**짝의 금지 여부 비교**(`comparePairProhibition`): 한쪽이라도 `uncertain` 구절이면 상대와 관계없이 `uncertain`, 아니면 금지 여부가 같으면 `same`, 다르면 `reversed`.

### 금지 여부 판정 (`negation.ts`)

`isProhibition(clause)`는 `{ kind: 'prohibited', marker } | { kind: 'allowed' } | { kind: 'undeterminable', reason }`을 돌려준다. 판정 순서는 아래와 같다.

1. 낱말 예외(어절 앞, 뒤 글자 조건)와 예외 패턴(공백 무시 정규식)에 맞은 구간을 구분자(`\u0000`)로 바꾼다. 앞뒤 글자가 이어져 표지가 생기지 않게 한다(«잊지 마세요»의 «마세요»가 표지가 되지 않음).
2. 표지를 데이터 순서로 찾아 처음 맞은 것을 `marker`로 돌려준다. 맞는 것이 없으면 `allowed`다.
   - 일반 표지: 공백을 모두 지운 글자에서 포함 여부(`안됨`·`하지마세요` 같은 띄어쓰기 변형도 맞음).
   - 낱말 표지: 예외를 지운 원문에서 어절 앞 일치(`일주일간금주`처럼 붙여 쓴 것은 못 잡음).
   - **«지 마» 규칙**: 뒤에 금지 어미(`세요`·`십시오`·`십쇼`·`시오`·`시고`·`시지`·`시길`·`시기`·`셔`·`라`·`요`)나 어절 끝(한글이 아닌 글자·글 끝)이 올 때만 표지다(«가지마다»는 아님).
   - **«않도록/않게» 규칙**: `않도록`·`않게` 뒤에 `하`·`해`·`주의`·`조심`·`유의`가 올 때만 표지다. 그 밖의 서술어가 오면 목적절이라 금지가 아니다. «잊지 않도록»·«빼먹지 않도록/않게»는 예외로 먼저 지운다.
   - **단독 기호 `X`·`x`·`×`**: 앞뒤가 영문자(하이픈으로 이어진 경우 포함)면 영문 낱말(`XL`·`box`·`X-ray`), 바로 뒤가 `선`이면 엑스선, 뒤에 (공백을 건너) 숫자가 오면 곱셈(`1정 X 3회`·`2 × 3일`)이라 표지가 아니다. 소문자 `x`·`×`는 바로 앞이 숫자여도(`하루 3x`) 곱셈으로 본다. 한글과 붙은 `술X`는 표지다.
3. **Zod 검증과 fail-closed**: 번들 데이터는 모듈 로드 때 한 번 Zod로 검증한다. 형식이 틀리면 예외를 던지지 않고 모든 구절에 `undeterminable`을 돌려주는 판정 함수를 만든다. 호출 쪽은 이를 EXC로 바꾼다(R3m은 `금지 표현 비교 불가 (R3m)`, R3b는 `금지 표현 비교 불가 (R3b)`).

`cachedJudge`는 구절별 판정을 기억하고, 판정 함수가 던지면 기억하지 않고 그대로 던진다. 단계 A·B는 같은 구절을 한 번만 판정한다.

### 단계 A — 메모 근거 문장 (`checkStageA`)

1. `evidence.type`이 `memo`가 아니면 사유가 없다. 메모 줄은 `memo.split('\n')`의 0부터 센 인덱스다.
2. **R1**: `lines`가 비었거나(`근거 메모 줄 없음 — 내용 추가 의심`), 범위 밖 번호(`존재하지 않는 메모 줄 (n)`), 빈 줄·공백만 있는 줄(`빈 메모 줄 (n)`)이면 R1만 남기고 끝낸다. 비교할 메모가 없기 때문이다.
3. 최종 한국어 구절과 근거 메모 줄들의 구절을 나눠 한 번만 짝짓고(`memoize`), R2m·R3m·Y7을 판정한다. 규칙마다 `guardRule`로 감싸 던지면 EXC(`검사 중 예외 (규칙)`) 하나로 바꾸고 나머지 규칙은 계속 판정한다. 같은 규칙·문구·필드의 사유는 하나만 남긴다.

**R2m** (`숫자 다름 — 메모 «…» ↔ «…»`)
- 짝지은 구절마다 최종 한국어 구절과 메모 구절의 숫자를 항목별 값 목록(다중집합 + 등장 순서)으로 양방향 비교한다(`sameByCategory(메모, 최종)`). 메모 쪽 `other`(단위 없는 숫자)는 아직 맞추지 않은 최종 쪽 항목 중 값이 같은 첫 항목의 항목으로 바꿔 값만 같아도 인정한다. 짝지은 구절에서 숫자가 빠지거나 늘거나 항목이 다르거나 순서가 다르면 빨강이다(«아침 1정 저녁 2정» ↔ «아침 2정 저녁 1정»).
- 모호 묶음 중 `right`가 있는 묶음은 왼쪽 구절들과 소비된 오른쪽 구절들을 각각 순서대로 이어 같은 비교를 한다(`숫자 다름 — 짝을 정하지 못한 구절 …`). `right`가 빈 묶음은 숫자 비교 없이 Y7만 남긴다.
- 짝 없는 최종 구절에 숫자(정규화 불가 포함)가 있으면 `메모에 없는 숫자 — «…»` 빨강이다.
- 정규화 불가 숫자가 있어도 나머지 비교는 계속하고 EXC(`숫자 비교 불가 (R2m)`)를 함께 낸다.
- 어느 최종 구절과도 짝지어지지 않은 메모 구절의 숫자는 보지 않는다(한 메모 줄의 지시를 여러 문장으로 나눈 경우. 그 구절이 빠졌는지는 확인 화면의 메모 줄 확인이 맡는다).

**R3m**
- 짝(`pairs`)과 `unpairedLeft`의 구절 중 `undeterminable`이 하나라도 있으면 다른 판정 없이 EXC 하나다.
- 짝의 비교가 `reversed`이면 `금지 표현 반전 — 메모 «…» ↔ «…»` 빨강. `uncertain`이 하나라도 있으면 Y7(`나열의 금지 여부 불명 — 확인 필요`).
- 짝 없는 최종 구절에 금지 표지가 있으면 `메모에 없는 금지 지시 — «…»` 빨강.

**Y7**: 모호 구절이 있으면 `지시 대응 불명확 — 확인 필요`. 금지 표지도 숫자도 없는 짝 없는 최종 구절이 있으면 `지시 누락·추가 의심 — 확인 필요`.

### 단계 A — 약 표 행 (`checkMedA`)

규칙마다 `guardRule`로 감싼다. 결과는 `{ target: { kind: 'med', index }, status, reasons }`이고 `index`는 `input.meds`의 위치다.

| 규칙 | 판정 |
|------|------|
| R4 | `source`가 `krcore`면 건너뛴다. `dose`·`frequency`·`days` 중 값이 있고 `manualFields`에 없는 필드의 숫자가 `sourceText`의 숫자 항목에 있어야 한다(`원문에 없는 숫자 — 1회량 3`, `field`는 필드 이름). 대상 필드가 있는데 `sourceText`가 비었으면 EXC(`원문 없음 — R4 검사 못 함`) |
| Y1 | 정기 약은 제품명·1회량·단위·횟수·일수·시간 칸, 자유 용법 약은 제품명·용법 문장(`freeText`)이 비면 `빈 칸 — …` |
| Y2 | `frequency` 1~4 밖, `days` 1~90 밖(`횟수 범위 밖(1~4) — 5`). 자유 용법 약은 일수만 본다 |
| Y3 | 자유 용법이 아닌 약만: `시간 칸 수(n) ≠ 횟수(m)`, `같은 시간 칸 중복`, `slotsDefaulted`면 `시간 칸 기본 배치 — 확인 필요` |
| Y4 | `lookupIngredient`가 못 찾으면 `사전에 없는 성분 — 확인 필요` |
| Y6 | `irregular`면 `자유 용법 문장` |

**R4 근거 항목**: 원문(`sourceText`)에서 `extractKoWithUnits`로 뽑은 항목 중 `other`(단위 없는 숫자)는 어느 필드의 근거로도 인정한다. 그 밖에는 필드마다 항목이 같아야 한다 — `dose`는 `dose`, `frequency`는 `count`, `days`는 `duration` 중 단위 `일`(«일분» 포함). 값은 `Number(항목 값) === 필드 값`으로 비교한다. 시각·체온·날짜 항목은 어느 필드의 근거도 아니다. 기간은 환산하지 않는다(«2주»는 일수 14의 근거가 아니다). 줄 시작·공백 뒤의 `.5`는 `0.5`로 읽는다. 빨강이 있고 원문에 정규화 불가 숫자가 있으면 EXC(`숫자 비교 불가 (R4)`)를 함께 낸다.

### 단계 B (`checkStageB`)

`free` 문장 하나를 `translateState`에 따라 판정한다. 없는 `sentenceId`, `free`가 아닌 문장, `notNeeded` 문장은 `state` 그대로·`results: []`다. 문장의 기존 사유 중 단계 B 사유(`field`가 `translated`·`backTranslated`)만 새 사유로 바꾸고 단계 A 사유는 앞에 남긴다. 그래서 단계 B 실패가 먼저 나온 빨강을 지우지 못한다. 결과는 `state.results`의 같은 대상을 교체하고 문장의 `status`·`reasons`도 맞춘다.

| 상태 | 실행 | 사유 |
|------|------|------|
| `ok` | R2t·R2b·R3b·Y7 | 검사 결과대로 |
| `backFailed`, 또는 `ok`인데 역번역이 비었거나 공백뿐 | R2t만 | + Y5 `역번역 없음 — 금지 표현·숫자 순서 검사 못 함` |
| `forwardFailed`, 또는 번역문이 비었거나 공백뿐 | 검사 없음 | Y5 `번역 없음 — 다시 번역 필요` |

**R2t**: 최종 한국어 값 다중집합 ↔ 번역문 값 다중집합(순서 무시). 한국어 시각 값 `HH:MM`은 시·분 숫자로 펼친다(`09:30` → `9`·`30`, `09:00` → `9`). 한국어 날짜 `M-D`는 월·일로 펼친다. 번역문의 선택 값(zh `一`)은 필수 값을 맞추고 남은 한국어 값에 같은 값이 있으면 짝지어 소비하고 없으면 버린다. 다르면 `번역문 숫자 다름 — «…» ↔ «…»`, 정규화 불가 숫자가 있으면 EXC(`숫자 비교 불가 (R2t)`)를 함께 낸다. 단위를 보지 않는다.

**R2b**: 최종 한국어 구절과 역번역 구절의 짝마다 항목별 값 목록이 순서까지 같아야 한다. 한쪽에만 단위가 빠진 값(«38도» ↔ «38»)은 어느 방향이든 `sameByCategory`가 통과하면 같다고 본다. 모호 묶음은 `right`가 있으면 왼쪽·오른쪽을 각각 순서대로 이어 대조한다. 숫자가 있는 짝 없는 구절은 왼쪽이면 `역번역에 없는 숫자 — «…»`, 오른쪽이면 `역번역에 생긴 숫자 — «…»` 빨강이다. 정규화 불가 숫자가 있으면 EXC(`숫자 비교 불가 (R2b)`)를 함께 낸다.

**R3b**: 구절 중 `undeterminable`이 있으면 EXC 하나. 짝이 `reversed`면 `금지 표현 반전 — «…» ↔ 역번역 «…»`, 짝 없는 왼쪽 금지 구절은 `역번역에서 사라진 금지 지시 — «…»`, 짝 없는 오른쪽 금지 구절은 `역번역에 생긴 금지 지시 — «…»` 빨강이다. 한쪽이라도 `uncertain`인 짝이 있으면 Y7(`나열의 금지 여부 불명`)이다.

**Y7**: 모호 구절이 있으면 `지시 대응 불명확`, 금지 표지·숫자가 없는 짝 없는 구절이 양쪽 어디에든 있으면 `지시 누락·추가 의심`이다(모두 `field: backTranslated`).

### 다시 검사 (`recheck`)

| `change.kind` | 다시 판정하는 것 | 확인 상태 |
|---------------|------------------|-----------|
| `sentence` | 그 문장의 단계 A. 아래 규칙 참조 | 그 문장 확인 전 |
| `memoLine` | 그 줄을 근거로 쓰는 모든 문장의 단계 A | 영향받은 문장 확인 전 |
| `med` | 그 행의 R4·Y1~Y6, 그 행 근거 문장 다시 만들기 | 그 행과 근거 문장 확인 전 |
| `remove` | 없음 | 그대로 |
| `restore` | 없음 | 그대로 |

대상이 없거나(없는 문장 id·행 index, 이미 뺀 문장 빼기, 빼지 않은 문장 되돌리기) 할 일이 없으면 입력 `state` 그대로·`results: []`다.

- **`sentence`**: `evidenceLines`가 있으면 근거를 그 줄들의 `memo` 근거로 바꾼다. `code`가 있으면 `phraseText('ko', code)`(없으면 `change.ko`, 그것도 없으면 이전 `ko`)로 검수 문장(`kind: phrase`, `translateState: notNeeded`, 번역·역번역 지움)이 된다. `ko`가 바뀌면 코드 없는 `free` 문장(`aiTranslated: true`)이 되고 번역·역번역을 지워 `translateState: forwardFailed`, 단계 B 사유는 Y5(`번역 없음 — 다시 번역 필요`)로 바꾼다(다시 번역은 정리·번역 API 토픽이 요청하고 그 결과로 `checkStageB`를 다시 부른다). 근거 줄만 바꾸면 이전 단계 B 사유를 남긴다.
- **`memoLine`**: `line`이 `0..줄 수`(줄 수면 추가)이고 `text`에 줄바꿈이 없을 때만 적용한다. 범위 밖이거나 줄바꿈이 든 `text`는 뒤 줄 번호가 밀려 다른 문장의 근거가 다시 판정 없이 바뀌므로 상태 그대로다. 번역은 바뀌지 않으므로 `free` 문장의 단계 B 사유를 남긴다.
- **`med`**: `fields`에서 값이 `undefined`가 아니고 현재 값과 다른 필드(시간 칸은 내용 비교)만 «바꾼 필드»로 보고 `manualFields`에 중복 없이 더한다. 그 필드만 R4에서 빠지고 바꾸지 않은 필드는 R4를 다시 계산한다. `slots`를 바꾸면 `slotsDefaulted: false`, `productName`을 바꾸면 성분을 다시 찾도록 `ingredientCode`를 지운다. 행의 `confirmed`는 `false`가 된다. 그 행의 `prescription` 근거 문장은 정기 약 `dose` 문장이면 `fillDose('ko', med)`로 다시 만들고(만들 수 없으면 이전 `ko`를 남기고 행의 Y1이 알림), 자유 용법 `free` 문장이면 `freeText`로 다시 만들며 한국어가 바뀌면 번역을 지운다. 반환 `results`는 행 결과가 맨 앞이다.
- **`remove`**: 문장을 `removed`에 더한다. 체크한 코드(`checked` 근거 문장의 `code`, 아니면 `sentence.code`)가 `input.checkedCodes`에 있을 때만 그 코드를 빼고 `{ id, uncheckedCode }`로 남긴다. 판정·확인 상태는 그대로다.
- **`restore`**: `removed`에서 빼고, `uncheckedCode`가 있고 `checkedCodes`에 아직 없을 때만 다시 넣는다.

### 출력 잠금 (`computeLock`)

`computeLock(state, phrases = loadPhrases())`는 `{ results, outputLocked, lockReasons, missingTemplates }`를 돌려준다. 빼지 않은 문장과 모든 약 표 행이 대상이다.

| 이유 | 조건 |
|------|------|
| `unconfirmed` | 빼지 않은 문장 또는 약 표 행 중 `confirmed`가 `false`인 것이 있음 |
| `red` | 빼지 않은 대상의 결과 또는 문장 자체 `reasons`에 R 규칙(R1·R2m·R2t·R2b·R3m·R3b·R4) 사유가 있음. 등급표에서 빨강인 규칙 중 `DATA`를 뺀 것이다 |
| `noWardPhone` | `wardPhone`이 비었거나 공백뿐 |
| `missingTemplate` | `missingTemplates`가 비어 있지 않거나 문장·행에 DATA 사유가 있음 |

`lockReasons`는 위 순서로 담고, 하나라도 있으면 `outputLocked: true`다. 넷 다 없을 때만 열린다.

**없는 틀**
- **책자 단위**: `loadPhrases()`가 `ok: false`일 때 오류의 `lang`이 선택 언어·`ko`·`ingredients`인 것만 `<lang>:<path>`로 `missingTemplates`에 넣는다(중복 없음). 다른 언어만 깨진 경우는 이 책자를 잠그지 않는다. `ok: false`인데 오류 목록이 비면 깨진 범위를 전부로 보고 세 부분을 `<lang>:*`로 잠그고 모든 틀을 없다고 본다.
- **문장·행 단위**: 선택 언어와 `ko` 각각에서 틀이 없으면 그 대상의 결과에 DATA 사유(`문장 틀 없음 — <lang>:<section>.<key>`)를 더한다. 문장은 쓰는 교육 코드(`phrase`의 `code`, `checked` 근거의 `code`) → `education.<code>`, 약 행은 `units.<unitCode>`(`field: unitCode`)와 칸마다 `slots.<slot>`·`meals.<mealCode>`(`field: slots`)다. 약 행의 DATA는 그 행의 `dose` 근거 문장에도 단다. 데이터가 깨졌으면 오류가 난 언어 파일 전체를 쓸 수 없다고 보고, 오류가 없는 언어는 있다고 본다. 정상이면 `Object.hasOwn`으로 조회한다(프로토타입 키는 없는 것).
- 반환 `results`는 `state.results` 전체에 이번에 계산한 DATA 사유를 합친 목록이다. 이전 DATA 사유는 지우고 다시 계산하며, 결과가 없던 DATA 대상은 뒤에 새 결과로 붙고 등급은 다시 계산한다.

### 오류 주입 판 검증

원본·주입 판 모두 `runAll(state)`(`checkFixtures.ts`)로 판정한다: `checkStageA`를 먼저 부른 뒤, 단계 A 뒤 남은 문장 중 번역이 필요한(`kind`가 `free`이고 `translateState`가 `notNeeded`가 아닌) 모든 문장에 문장 순서대로 `checkStageB`를 부른다. 단계 A를 먼저 불러야 단계 B 사유가 덮어써지지 않는다.

| 대상 | 테스트가 확인하는 것 |
|------|----------------------|
| 원본 10건(`check.clean.test.ts`) | `CheckStateSchema` 통과, `input.memo`가 `memo.txt`와 같음, `meds`가 `meds.json`과 `sourceText`만 다름(모든 행에 `sourceText` 있음), 비어 있지 않은 메모 줄마다 근거 문장이 있음, 약 표 행마다 근거 문장(정기 `dose`·필요시 `free`)이 있음, `runAll` 뒤 `results`·문장 `status`에 빨강 0(노랑 허용), 번역이 필요한 문장마다 단계 B 1회, 번역문을 비우면 Y5(`translated`)·노랑. 10건 전체: en·zh·vi·th 각 1건 이상, 태국 숫자 번역문, 체크한 교육 코드, 코드로 치환된 `phrase` 문장, 같은 코드 합치기 대상 |
| 주입 판 45건(`check.injected.test.ts`) | 상태가 원본과 다름, `expect`의 `(대상, 규칙)`이 모두 `red`이고 `reasons`에 그 규칙이 있음, `neg` 범주는 대상의 빨강 사유가 R3m·R3b뿐, 기대하지 않은 대상에 빨강이 없음, 모든 문장·행을 확인해도 `computeLock(...).lockReasons`에 `red`가 있음 |
| 범주 구성 | 범주(`r1`·`num`·`neg`)마다 10건 이상·전체 30건 이상. `r1`은 5개 이상 예시에 걸치고 근거 줄 유형(`empty`·`outOfRange`·`blank`)을 모두 담음. `num` 세부 유형 각 3건 이상(규칙은 R2m·R2t·R2b), `neg` 세부 유형 각 4건 이상(`neg-memo` → R3m, `neg-back` → R3b) |

모듈 단위 테스트는 `src/check/*.test.ts`에 있다. 실행은 아래와 같다(`dom` 프로젝트).

```bash
npx vitest run src/check fixtures/examples/check.clean.test.ts fixtures/examples/check.injected.test.ts
```

## Constraints

**공개 함수 계약**
- 단계 A·B, `recheck`, `computeLock`은 검사 중 예외를 던지지 않고 EXC로 바꿔 돌려준다(`guardRule`). 판정 불가를 조용히 통과시키는 경우는 없다.
- 입력은 `CheckStateSchema`를 통과한 값이라고 가정한다. 스키마를 거치지 않은 값은 막지 않는다.
- 입력 길이 상한은 이 모듈에 없다. 메모·문장·번역문의 길이 제한은 UI·API 경계가 맡는다.
- 사용자에게 보이는 사유 문구(`message`)는 한국어 고정 문구다. 규칙 식별은 `rule`·`field`로 한다.
- 번역문의 금지 여부는 판정하지 않는다. 외국어 문장은 역번역(한국어)으로 비교한다. 형태소 분석기를 쓰지 않고 자체 조사·어미 목록으로 어절 끝을 자른다.

**알려진 한계**
- **고유어 수사**: «세 끼»·«두 번» 같은 고유어 수사는 숫자로 읽지 않는다(아라비아·태국·1~99 한자 숫자만). 메모 «하루 3번» → 정리 «하루 세 번»은 거짓 빨강이 된다. 100 이상·`零`·`万` 한자 숫자와 로마 숫자는 «숫자 비교 불가» 노랑이다.
- **12시간제 미변환**: 오전/오후 변환은 하지 않는다(«오후 3시» ↔ `15:00`은 같은 값이 아니다).
- **R2t는 단위를 보지 않는다**: 기간↔횟수가 뒤바뀐 번역(«2주 동안 드세요» ↔ «一周两次»)은 R2t로 잡히지 않고, 역번역이 실패(`backFailed`)하면 놓친다.
- **R4는 1회량 단위를 맞추지 않는다**: `dose`는 용량 단위 아무거나(`정`·`mg` 등)의 숫자와 같으면 근거로 인정한다. 일수만 단위 `일`로 좁힌다. 단위 없는 숫자는 어느 필드에든 인정한다.
- **올바르게 나뉜 나열의 거짓 빨강**: 정리가 한 메모 구절을 쉼표로 나누거나 한 구절 안 어순만 바꾸면 항목별 값 순서 비교가 거짓 빨강을 낼 수 있다. 메모 `other` 값은 앞에서부터 배정한다. 올바르게 풀어 쓴 나열도 일부 노랑이 된다(조사 없는 여러 어절 명사 구절이 금지 구절 앞에 있으면 금지 여부 불명 Y7).
- **대조 «은/는»·허용 의도의 명사 나열**: «은/는»을 대조로 쓴 나열, 한 어절 명사를 허용 의도로 쓴 메모는 앞 구절이 금지 구절에 합쳐져 반전이 통과할 수 있다.
- **금지 표지 오인·놓침**: «피해가 없습니다»·«말기 암»·관형형 «~하는»·«좋은»을 금지로 오인할 수 있고, 붙여 쓴 «일주일간금주»는 낱말 표지가 어절 앞에서만 맞아 놓친다.
- **구절 나누기**: 어절 끝 «고»는 연결 어미인지 따지지 않고 나눈다(«최고 »·«참고 »). 번호 목록 «1. 샤워 금지 2. 운동 금지»는 다음 번호가 앞 구절에 붙는다.
- **메모 쪽 동점 후보가 갈리면**: 메모에 없는 숫자도 노랑으로 끝난다(«샤워 금지, 샤워 허용» ↔ «3일간 샤워하지 마세요»). 대조할 상대 묶음이 없으면 숫자 비교 없이 노랑이다.
- **`forwardFailed` 자유 문장은 `computeLock`이 잠그지 않는다**: Y5는 노랑이라 `red` 이유가 아니다. 번역문이 없는 문장의 확인 버튼 잠금과 [다시 시도]·[빼기] 안내는 화면의 몫이다(문장이 `confirmed: false`인 동안은 `unconfirmed`가 잠근다).
- **`recheck`는 번역을 요청하지 않는다**: 고친 `free` 문장은 `forwardFailed`·Y5로 두고, 정리·번역 API가 번역을 받은 뒤 `checkStageB`를 다시 불러야 한다. 단계 A를 다시 불러도 이미 판정한 단계 B 사유는 남는다.
- **DATA는 의료진이 고칠 수 없다**: `recheck`로 풀리지 않는다. 틀 누락은 `loadPhrases()` 데이터 수정으로만 풀린다.
- **원본 빨강 0은 손으로 채운 상태 기준**: `clean.json`은 쉼표 분리·고유어 수사 등 알려진 거짓 빨강 패턴을 피해 쓴 값이다. 실제 AI 응답의 거짓 빨강률은 이 판으로 보장하지 않는다.
- 문장 틀 완비의 안내 문구("<언어> 문장 틀 없음: <틀 ID> — 관리자에게 알려 주세요")와 표시 위치는 화면 토픽이 만든다. 이 모듈은 `missingTemplates`와 DATA 사유만 돌려준다.
