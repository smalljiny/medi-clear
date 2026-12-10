// 의료진 화면 문구(한국어만). Story마다 자기 묶음을 뒤에 더한다
export const strings = {
  app: {
    name: 'MediClear',
  },
  steps: {
    label: '진행 단계',
    input: '입력',
    confirm: '확인',
    output: '출력',
  },
  status: {
    pass: '통과',
    phrase: '검수 문장',
    yellow: '노랑',
    red: '빨강',
    confirmed: '확인함',
  },
  screens: {
    input: '교육 메모 입력',
    processing: '안내책자 만드는 중',
    confirm: '번역 확인',
  },
  inputControls: {
    memoLabel: '교육 메모',
    languageLegend: '안내책자 언어',
    languages: {
      en: '영어 (en)',
      zh: '중국어 (zh)',
      vi: '베트남어 (vi)',
      th: '태국어 (th)',
    },
    phraseMissing: '문장 틀 없음',
    phraseMissingAction: '관리자에게 알려 주세요',
    educationGroups: {
      howToTake: '어떻게 먹나',
      avoid: '하면 안 되는 것',
      ifUnwell: '이상하면',
      storage: '보관',
    },
    recommended: '추천',
  },
} as const
