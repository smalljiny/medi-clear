# MediClear 배경 조사: Research Report
*Generated: 2026-12-09 | Sources: 14 | Adapters: [adapter-exa, adapter-firecrawl] | Failed: []*

## Executive Summary
LLM의 퇴원 안내 번역은 스페인어에서는 전문 번역에 근접하지만, 중국어·베트남어에서는 전문 번역보다 유의하게 낮고 임상적으로 의미 있는 오류가 더 많다([JAMA Netw Open 2025](https://jamanetwork.com/journals/jamanetworkopen/fullarticle/2839035)). 역번역은 품질 추정(QE) 점수만으로는 놓치는 임상적 위해 오류를 의사가 찾는 데 도움이 된다는 실험 근거가 있다([Mehandru et al., EMNLP 2023](https://aclanthology.org/2023.emnlp-main.712/)). AI 번역 + 사람 사후 편집(human-in-the-loop)은 전문 번역과 같거나 나은 품질을 더 짧은 시간에 냈다([npj Digit Med 2025](https://www.nature.com/articles/s41746-025-02055-6)). KR Core MedicationRequest 프로파일은 PRD가 가정한 필드와 일부 다르며(성분명은 확장, 약품은 HIRA EDI 코드, `timing.repeat.when`은 Must Support 아님), QR의 바이트 모드 최대 용량은 2,953바이트(40-L)라 압축 후에도 책자 크기에 상한이 있다([Wikipedia: QR code](https://en.wikipedia.org/wiki/QR_code)).

## 1. LLM 퇴원 안내 번역의 정확도 (언어별)
- 시애틀 아동병원 실제 퇴원 안내 34건(148개 구획)을 AI와 전문 번역으로 비교한 연구에서, AI는 스페인어 일부 영역에서 비열등했지만 **중국어·베트남어·소말리어에서는 모든 영역(유창성·적합성·의미·오류 심각도)에서 유의하게 낮았다**. 베트남어 의미 점수 AI 3.45 vs 전문 4.03, 중국어 3.31 vs 4.26(1~5점) ([JAMA Netw Open 2025](https://jamanetwork.com/journals/jamanetworkopen/fullarticle/2839035)).
- 같은 연구의 오류 예: 치료 약 문장 통째 누락, "비위관(nasogastric tube)"→"시험관(test tube)", "감각 변화"→"시(poetry) 변화". **누락과 용어 치환**이 대표 오류 유형이다(같은 출처).
- 응급실 자유 기술 안내 316문장을 ChatGPT-4·Google 번역으로 번역한 연구: 문장 단위 정확도 GPT 스페인어 97%, 중국어 95%. 그러나 **안내문 묶음 단위로는 중국어 GPT 번역의 24%에 1개 이상의 부정확**이 있었고, 위해 가능성은 문장 단위 ≤1%, 묶음 단위 ≤6% ([BMJ Qual Saf 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12252260/)). 저자들은 원문 병기와 기계 번역 고지를 안전 장치로 권고한다(같은 출처).
- 태국어: 범용 LLM이 영어-태국어 번역에서 일반화에 어려움을 보인다는 보고가 있으나 ([arXiv 2410.17145](https://arxiv.org/html/2410.17145)), **의료 퇴원 안내의 태국어 번역 정확도를 직접 잰 연구는 찾지 못했다(insufficient data found)**.
- 한국어를 원문으로 한 의료 번역 평가는 찾지 못했다. 위 근거는 모두 영어 원문 기준이다(추론: 한국어 원문은 정확도가 더 낮을 수 있으나 미검증).

## 2. 역번역 검증과 human-in-the-loop
- 의사가 기계 번역 결과를 환자에게 줄지 판단하는 실험에서, **QE는 적절한 신뢰(reliance)를 높였고, 역번역은 QE가 놓친 임상적 위해 오류를 더 많이 찾게 했다** ([Mehandru et al., EMNLP 2023](https://aclanthology.org/2023.emnlp-main.712/)). 확인자가 대상 언어를 못 읽는 MediClear의 전제와 맞는 근거다.
- 단, 이 연구도 역번역이 모든 오류를 잡는다고 보고하지 않는다. 역번역 모델이 원번역의 오류를 "복원"해 버리면 오류가 가려질 수 있다(추론: PRD FR-07의 "원문 없이 별도 호출"이 이 위험을 줄이는 설계).
- AI 번역 + 전문 언어학자 사후 편집은 6개 언어에서 전문 번역과 같거나 나은 품질, 더 높은 선호(46.5% vs 28.4%), 더 짧은 시간(7.1분 vs 16.8분)을 보였다 ([npj Digit Med 2025](https://www.nature.com/articles/s41746-025-02055-6)). 중국어(간체)가 포함되었다.
- 시사점(추론): MediClear의 "검수 문장(사전 번역) + 자유 문장만 AI + 역번역 + 코드 규칙 검사"는 근거 방향과 일치한다. 다만 역번역은 보조 수단이며, 검수 문장 비율을 높일수록 위험이 줄어든다.

## 3. 퇴원 책자 선례: AHRQ Project RED
- RED의 After Hospital Care Plan(AHCP)은 표지, 약 시간표, 진료 일정, 질문 기록 등으로 구성되고, RED 워크스테이션은 영어·중국어·스페인어로 인쇄할 수 있었다 ([AHRQ RED Toolkit](https://www.ahrq.gov/sites/default/files/publications/files/redtoolkit.pdf)).
- RED Tool 4는 **AHCP를 환자 선호 언어와 영어로 함께 제공**하고, 약 시간표의 기호·그림이 환자에게 의미 있는지 확인하며, teach-back으로 이해를 확인하라고 권고한다 ([AHRQ RED Tool 4](https://www.ahrq.gov/patient-safety/settings/hospital/red/toolkit/redtool4.html)). 서면 번역은 자격 있는 번역자가 맡아야 한다고 명시한다(같은 출처).
- 언어 장벽은 퇴원 안내 이해 저하와 연관되며 ([Karliner et al.](https://ncbi.nlm.nih.gov/pmc/articles/PMC3311126/)), 전문 통역 접근성 향상은 재입원 감소와 연관된다는 보고가 있다 ([Karliner et al. 2017](https://pmc.ncbi.nlm.nih.gov/articles/PMC5309198/)).
- 시사점(추론): PRD의 "한국어 병기"(질문 쪽·응급 카드)는 RED의 "선호 언어 + 현지 언어 병기"와 같은 방향이다. 책자 전체 한국어 병기 여부는 결정 사항이다.

## 4. QR + URL fragment 저장
- QR 최대 용량(40-L): 숫자 7,089자, 영숫자 4,296자, **바이트 2,953바이트** ([Wikipedia: QR code](https://en.wikipedia.org/wiki/QR_code)). 데이터가 커질수록 모듈이 촘촘해져 인쇄·스캔이 어려워진다 ([Push to Computer](https://blog.pushto.computer/posts/004-qr-code-shorter-data/)).
- URL `#` 뒤(fragment)는 브라우저가 서버로 보내지 않는다. 서버 없이 상태 전체를 URL에 담는 패턴은 LZ-String 등 압축 + base64/URI 인코딩으로 흔히 구현된다 ([ivakin.dev](https://ivakin.dev/blog/state-in-url), [Scott Antipa](https://www.scottantipa.com/store-app-state-in-urls)).
- QR은 숫자 모드가 base64보다 효율적일 수 있다(10진 인코딩이 QR 숫자 모드로 더 촘촘히 들어감) ([Huon Wilson](https://huonw.github.io/blog/2024/03/qr-base10-base64/)).
- 시사점(추론): 외국어 자유 문장(특히 태국어·베트남어 UTF-8 다바이트)을 그대로 담으면 용량을 빨리 소진한다. 검수 문장을 **코드로만** 담는 PRD FR-13 설계가 핵심이며, 실제 상한(약 개수 등)은 개발 초기 실측이 필요하다. 인쇄·스캔 안정성을 위해 실사용 상한은 2,953바이트보다 훨씬 낮게 잡아야 한다.

## 5. KR Core MedicationRequest (v2.0.0, FHIR R4)
- 약품 제품명: `medicationCodeableConcept`(HIRA EDI 약품 코드, extensible) 또는 `medicationReference`(KR Core Medication) ([KR Core MedicationRequest](http://www.hl7korea.or.kr/fhir/krcore/StructureDefinition-krcore-medicationrequest.html)).
- **약품 성분명**: 확장 `krcore-medicationIngredient`(ATC 코드, 1..*)로 표현한다(같은 출처). PRD FR-03의 `Medication.code`와 다르다.
- 1회량: `dosageInstruction.doseAndRate.dose[x]` — `doseQuantity` 또는 **`doseRange`**(범위)도 허용(같은 출처). PRD는 `doseQuantity`만 가정.
- 복용 횟수: `timing.repeat.frequency` + `period` + `periodUnit`(같은 출처). QD·BID 같은 약어 코드가 아니라 숫자와 주기로 표현되므로 "하루 n회"는 `period=1, periodUnit=d`일 때만 그대로 해석된다(추론).
- 용법: `dosageInstruction.text`, 처방 일수: `dispenseRequest.expectedSupplyDuration`(단위 선호값 `d`), 총량: `dispenseRequest.quantity`(같은 출처).
- **`timing.repeat.when`(아침·점심 등 시점)은 KR Core 차등 정의의 Must Support 항목에 없다**(같은 출처). 실제 파일에 없을 가능성이 높으므로 복용 시간표는 횟수에서 기본 배치를 유도하거나 노랑 처리하는 규칙이 필요하다(추론).
- 3.0.0-ballot 브랜치가 존재한다 ([KR Core 3.0.0-ballot](https://build.fhir.org/ig/hl7korea/krcore/branches/3.0.0-ballot/StructureDefinition-krcore-medicationrequest.html)) — 대상 버전 고정 필요.

## Key Takeaways
- 중·베 AI 번역은 전문 번역보다 유의하게 낮다는 최신 근거가 있으므로, "검수 문장 우선 + 자유 문장만 AI + 역번역 + 코드 규칙 검사" 구조를 유지하고, 출력물에 AI 번역 표시와 원문(한국어) 병기를 검토한다.
- 역번역은 QE보다 위해 오류를 더 잘 드러내지만 만능이 아니다. 숫자·부정 표현·근거 줄 같은 결정적 코드 검사를 1차 방어선으로 둔다.
- 태국어·한국어 원문 의료 번역의 정확도 근거는 없다 — 열린 질문으로 남긴다.
- KR Core 파서는 PRD 매핑을 수정해야 한다: 성분명 확장(ATC), `doseRange`, `frequency/period/periodUnit`, `when` 부재 처리, 대상 IG 버전(2.0.0) 고정.
- QR 바이트 상한 2,953바이트(40-L) — 검수 문장 코드화와 압축이 필수이고, 실사용 상한은 실측으로 정한다.

## Sources
1. [Accuracy of AI vs Professionally Translated Discharge Instructions (JAMA Netw Open 2025)](https://jamanetwork.com/journals/jamanetworkopen/fullarticle/2839035) — 중·베·소말리어에서 AI가 전문 번역보다 유의하게 낮음
2. [Evaluation of the accuracy and safety of MT of patient-specific discharge instructions (BMJ Qual Saf 2025)](https://pmc.ncbi.nlm.nih.gov/articles/PMC12252260/) — GPT-4 문장 정확도·묶음 단위 오류율·위해율
3. [Physician Detection of Clinical Harm in MT (EMNLP 2023)](https://aclanthology.org/2023.emnlp-main.712/) — 역번역이 QE가 놓친 위해 오류 탐지
4. [Human-in-the-loop strategies for AI translation of discharge instructions (npj Digit Med 2025)](https://www.nature.com/articles/s41746-025-02055-6) — AI+사후 편집이 전문 번역과 동등 이상
5. [AHRQ RED Tool 4: Diverse Populations](https://www.ahrq.gov/patient-safety/settings/hospital/red/toolkit/redtool4.html) — 선호 언어+영어 병기, 그림 확인, teach-back
6. [AHRQ RED Toolkit PDF](https://www.ahrq.gov/sites/default/files/publications/files/redtoolkit.pdf) — AHCP 구성, 다국어 인쇄
7. [Language Barriers and Understanding of Hospital Discharge Instructions](https://ncbi.nlm.nih.gov/pmc/articles/PMC3311126/) — 언어 장벽과 퇴원 안내 이해
8. [Convenient Access to Professional Interpreters Decreases Readmission](https://pmc.ncbi.nlm.nih.gov/articles/PMC5309198/) — 통역 접근성과 재입원
9. [Can General-Purpose LLMs Generalize to English-Thai MT?](https://arxiv.org/html/2410.17145) — 태국어 번역 일반화 한계
10. [KR Core MedicationRequest Profile v2.0.0](http://www.hl7korea.or.kr/fhir/krcore/StructureDefinition-krcore-medicationrequest.html) — KR CDI 매핑, Must Support 요소
11. [KR Core 3.0.0-ballot MedicationRequest](https://build.fhir.org/ig/hl7korea/krcore/branches/3.0.0-ballot/StructureDefinition-krcore-medicationrequest.html) — 차기 버전 존재
12. [QR code (Wikipedia)](https://en.wikipedia.org/wiki/QR_code) — 모드별 최대 용량
13. [Sharing Application State in a URL](https://ivakin.dev/blog/state-in-url) — fragment 압축 패턴
14. [10 > 64, in QR codes](https://huonw.github.io/blog/2024/03/qr-base10-base64/) — QR 숫자 모드 효율

## Methodology
Searched 20 queries (10 sub-queries × 2 adapters). Adapters used: adapter-exa, adapter-firecrawl. Adapters failed: none (Exa /contents 1개 URL 크롤 실패 — midasnetwork.us, 스니펫만 사용하지 않음).
Sub-questions investigated: (1) 역번역 검증 방식과 한계, (2) 중·베·태 LLM 의료 번역 정확도, (3) AHRQ Project RED와 LEP 퇴원 교육 근거, (4) QR 용량과 URL fragment 상태 저장, (5) KR Core FHIR R4 MedicationRequest 구조. Sources analyzed: 140개 고유 URL 중 7개 정독, 14개 인용.
