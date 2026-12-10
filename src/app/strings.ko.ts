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
  confirm: {
    refusedRed: '빨강 줄은 고치거나 빼야 확인할 수 있습니다',
    refusedForwardFailed: '번역하지 못한 줄은 다시 시도하거나 고쳐야 확인할 수 있습니다',
    refusedNotFound: '확인할 줄을 찾을 수 없습니다',
    evidenceChecked: '체크한 교육',
    evidenceMemo: (lines: string, text: string) => `${lines}줄: ${text}`,
    evidenceMemoNone: '메모',
    evidencePrescription: (row: number) => `처방 ${row}행`,
    lockUnconfirmed: (count: number) => `확인 안 한 줄 ${count}개`,
    lockRed: (count: number) => `빨강 ${count}개`,
    lockNoWardPhone: '병동 전화 없음',
    lockMissingTemplate: '문장 틀 없음',
    dataError: (part: string, id: string) => `${part} 문장 틀 없음: ${id} — 관리자에게 알려 주세요`,
    // 틀 ID 접두어(언어 파일·성분 사전)의 표시 이름
    partNames: {
      ko: '한국어',
      en: '영어',
      zh: '중국어',
      vi: '베트남어',
      th: '태국어',
      ingredients: '성분 사전',
    },
  },
} as const
