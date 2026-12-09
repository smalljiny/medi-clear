# medi-clear-check-engine 판정 기법: Research Report
*Generated: 2026-12-09 | Sources: 15 | Adapters: [adapter-exa, adapter-firecrawl] | Failed: []*

## Executive Summary
임상 텍스트의 부정 탐지는 규칙 기반 신호어 목록(NegEx 계열)이 표준 출발점이다. 신호어는 언어마다 크게 다르기 때문에 언어별 어휘를 따로 만들어야 한다 ([Chapman et al. 2013](https://pmc.ncbi.nlm.nih.gov/articles/PMC3923890/)). 한국어 부정에는 짧은 부정(안·못), 긴 부정(-지 않다·-지 못하다), 금지(-지 말다)가 있고, LLM은 한국어 부정이 들어간 문장에서 성능이 떨어진다 ([Thunder-KoNUBench, ACL 2026](https://aclanthology.org/2026.findings-acl.324.pdf)). 그래서 금지 표현의 반전은 AI가 아니라 코드로 판정하는 것이 맞다. 브라우저용 한국어 형태소 분석기(garu-ko, WASM)도 있지만, 라이선스가 명시되지 않았고 모델이 1.43MB다. 우리 용도(조사 제거와 토큰 겹침)라면 어절 끝의 조사·어미를 잘라 내는 무의존 방식으로 충분하다 ([garu-ko](https://www.npmjs.com/package/garu-ko), [hangul-search-tokenizer](https://github.com/LeeGyeongPil/hangul-search-tokenizer)). 숫자 오역은 LLM 번역에서 흔하고 ([Tang et al. 2025](https://arxiv.org/html/2501.04927)), 역번역은 품질 추정이 놓치는 임상적 위해 오류를 의사가 찾아내게 돕는다 ([Mehandru et al., EMNLP 2023](https://aclanthology.org/2023.emnlp-main.712/)).

## 1. 한국어 부정·금지 표현 탐지
- 한국어 부정은 짧은 형태(동사 앞 안·못)와 긴 형태(-지 않다·-지 못하다)로 나뉘고, 명령·청유의 금지는 -지 말다(-지 마세요, -지 말고)로 표현한다 ([Preply](https://preply.com/en/blog/negation-in-korean/), [Elon.io](https://elon.io/grammar/korean/verb-reference/negative-forms-table)).
- NegEx 다국어 확장 연구에 따르면 "no/not" 같은 핵심 신호어는 언어 공통이지만, 나머지 신호어는 언어마다 크게 달라 번역만으로는 옮길 수 없다 ([Chapman et al. 2013](https://pmc.ncbi.nlm.nih.gov/articles/PMC3923890/)). 규칙 기반 휴리스틱 부정 탐지는 빠르고 일반화도 잘 되는 편이다 ([PMC7910278](https://pmc.ncbi.nlm.nih.gov/articles/PMC7910278/)).
- 한국어 부정 이해 벤치마크에서 47개 LLM의 성능이 부정 문장에서 떨어졌다 ([Thunder-KoNUBench](https://aclanthology.org/2026.findings-acl.324.pdf)).
- 시사점: 금지 표지 목록(금지, 마세요·말고·말 것, 않/못 + 어간, 삼가, ~하면 안 됩니다)을 데이터로 두고 정규식으로 판정한다. 이중 부정(«빼먹지 않도록»처럼 금지가 아닌 부정)은 목록 설계로 처리한다(미검증 — 예시 세트로 확인 필요).

## 2. 구절 나누기와 토큰화 (브라우저, 형태소 분석기 없이)
- 한국어는 절을 연결 어미(-고, -(으)며, -지만, -는데, -(으)면)로 잇는다 ([Elon.io connectives](https://elon.io/grammar/korean/connectives/overview), [Wikipedia Korean grammar](https://en.wikipedia.org/wiki/Korean_grammar)). 학술 연구는 절 분리에 결정 트리나 구문 분석을 썼지만 ([Kim & Lee 2003](https://aclanthology.org/U03-1005.pdf)), 메모·안내문처럼 짧은 지시문은 구두점과 연결 어미 규칙으로 나눌 수 있다(원본 스펙 §3.3의 접근).
- garu-ko는 브라우저에서 WASM으로 돈다(모델 1.43MB, WASM 201KB gzip, F1 96%). 라이선스는 "SEE LICENSE IN LICENSE"로 표준 라이선스가 아니다 ([npm garu-ko](https://www.npmjs.com/package/garu-ko)).
- hangul-search-tokenizer(MIT, 무의존)는 어절 끝 조사·어미를 잘라 «학교»가 «학교에»를 찾게 한다. npm에는 아직 올라와 있지 않고, 저자도 벤치마크 규모가 작다고 밝힌다 ([GitHub](https://github.com/LeeGyeongPil/hangul-search-tokenizer)).
- 시사점: 구절 짝짓기에는 "두 글자 이상 토큰 겹침"만 필요하므로 자체 조사 목록으로 끝을 자르는 방식을 쓴다. 새 라이브러리가 필요 없다.

## 3. 숫자 추출과 정규화
- LLM 번역의 숫자 오류는 흔하고, 큰 단위(백만·억)가 들어가면 오류율이 20%까지 오른다 ([Tang et al. 2025](https://arxiv.org/html/2501.04927)). NMT의 숫자 번역도 행동 테스트에서 오류가 드러났다 ([Wang et al., ACL Findings 2021](https://aclanthology.org/2021.findings-acl.415.pdf)).
- 유니코드 십진 숫자(태국 숫자 ๑๒๓ 등, 범주 Nd)는 위치값만 바꾸면 ASCII로 바꿀 수 있다. anynum이 그 방식이다 ([anynum](https://github.com/naturalintelligence/anynum)). JavaScript에서는 `\p{Nd}` 정규식으로 의존성 없이 구현할 수 있다.
- 한자 숫자(一二三, 十, 百)는 위치값이 아니라 곱셈·덧셈 체계라 별도 변환이 필요하다 ([chinese-numbers-converter](https://github.com/anton-bot/chinese-numbers-converter.js/blob/master/README.md)).
- 시사점: 번역은 아라비아 숫자로 요청하고(변경표 C-05), 검사 엔진은 Nd 정규화와 1~99 범위의 한자 숫자 변환만 구현한다. 그 밖의 값은 비교할 수 없는 숫자로 보고 노랑으로 판정한다.

## 4. 역번역 검사의 근거
- 응급실 퇴원 안내 번역에서 역번역은 품질 추정(QE)이 놓치는 임상적 위해 오류를 의사가 더 많이 찾게 했다 ([Mehandru et al., EMNLP 2023](https://aclanthology.org/2023.emnlp-main.712/)).
- 퇴원 안내 AI 번역에서 사람이 검토에 참여하면(human-in-the-loop) 전문 번역과 같거나 더 나은 품질을 냈다 ([npj Digital Medicine 2025](https://www.nature.com/articles/s41746-025-02055-6)).
- 생성형 AI의 응급처치 번역에서도 안전에 치명적인 오류를 사람이 검증해야 했다 ([JLCE 2026](https://doi.org/10.70267/jlce.2026.v3n4.2337)).

## Key Takeaways
- 금지 표현 판정은 데이터로 둔 신호어 목록 + 정규식으로 한다. 이중 부정·금지가 아닌 부정을 예시 세트의 오류 주입 판으로 검증한다.
- 구절 짝짓기용 토큰화는 자체 조사·어미 목록으로 끝을 자른다. 형태소 분석기는 라이선스와 크기 때문에 들이지 않는다.
- 숫자는 `\p{Nd}` 정규화 + 작은 범위의 한자 숫자 변환으로 처리하고, 정규화할 수 없는 숫자는 노랑으로 보인다.
- 역번역 비교(R2b·R3b)는 연구로 뒷받침되는 위해 오류 탐지 수단이다.

## Sources
1. [Thunder-KoNUBench (ACL 2026)](https://aclanthology.org/2026.findings-acl.324.pdf) — 한국어 부정 이해, LLM 성능 저하
2. [Chapman et al. 2013, Extending the NegEx Lexicon](https://pmc.ncbi.nlm.nih.gov/articles/PMC3923890/) — 다국어 부정 신호어
3. [PMC7910278 heuristic negation detection](https://pmc.ncbi.nlm.nih.gov/articles/PMC7910278/) — 규칙 기반 부정 탐지
4. [Preply — Korean negation](https://preply.com/en/blog/negation-in-korean/) — 안·못·-지 않다·-지 말다
5. [Elon.io — negative forms](https://elon.io/grammar/korean/verb-reference/negative-forms-table) — 부정 형태 표
6. [Elon.io — connective endings](https://elon.io/grammar/korean/connectives/overview) — 연결 어미
7. [Wikipedia — Korean grammar](https://en.wikipedia.org/wiki/Korean_grammar) — 절 연결 어미
8. [Kim & Lee 2003, S-clause segmentation](https://aclanthology.org/U03-1005.pdf) — 한국어 절 분리
9. [npm garu-ko](https://www.npmjs.com/package/garu-ko) — 브라우저 형태소 분석기
10. [hangul-search-tokenizer](https://github.com/LeeGyeongPil/hangul-search-tokenizer) — 무의존 조사·어미 제거
11. [Tang et al. 2025, Numerical Translation with LLMs](https://arxiv.org/html/2501.04927) — 숫자 오역
12. [Wang et al. 2021, Numerical Translation NMT](https://aclanthology.org/2021.findings-acl.415.pdf) — 숫자 행동 테스트
13. [anynum](https://github.com/naturalintelligence/anynum) — 유니코드 숫자 정규화
14. [Mehandru et al., EMNLP 2023](https://aclanthology.org/2023.emnlp-main.712/) — 역번역으로 위해 오류 탐지
15. [npj Digital Medicine 2025](https://www.nature.com/articles/s41746-025-02055-6) — human-in-the-loop 번역

## Methodology
Searched 7 queries. Adapters used: adapter-exa, adapter-firecrawl. Adapters failed: none.
Sub-questions investigated: (1) 한국어 부정·금지 표현 규칙 탐지, (2) 브라우저 구절 분리·조사 제거, (3) 숫자 추출·정규화, (4) 역번역 오류 탐지 근거. Sources analyzed: 15 (deep-read 6).
