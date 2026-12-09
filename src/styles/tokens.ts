// 디자인 토큰의 단일 원천(원본 스펙 §3.7)
// 이 파일은 다른 모듈을 import하지 않는다. tokens.css 생성 스크립트가 Node 타입 제거로 직접 불러온다

const colors = {
  canvas: '#FFFFFF',
  surface1: '#F4F4F4',
  ink: '#161616',
  inkMuted: '#525252',
  hairline: '#E0E0E0',
  controlBorder: '#8D8D8D',
  primary: '#0F62FE',
  onPrimary: '#FFFFFF',
  primaryPressed: '#002D9C',
  // 상태: 빨강(차단)
  redText: '#A2191F',
  redBg: '#FFF1F1',
  redBorder: '#DA1E28',
  dangerFill: '#DA1E28',
  // 상태: 노랑(주의). 노랑 테두리색은 대비가 낮아 글자색으로 쓰지 않는다
  yellowText: '#684E00',
  yellowBg: '#FCF4D6',
  yellowBorder: '#F1C21B',
  // 상태: 통과
  passText: '#0E6027',
  passBg: '#DEFBE6',
  passBorder: '#24A148',
  // 검수 문장 표시
  phraseText: '#0043CE',
  phraseBg: '#EDF5FF',
} as const

export const tokens = {
  colors,
  fonts: {
    sans: '"IBM Plex Sans", "IBM Plex Sans KR", "IBM Plex Sans Thai", "Noto Sans SC", sans-serif',
    mono: '"IBM Plex Mono", monospace',
  },
  fontSizes: {
    staffBody: '17px',
    patientBody: '18px',
    cardTitle: '24px',
    subhead: '20px',
    printBody: '12pt',
    printTitle: '16pt',
  },
  lineHeights: {
    body: 1.5,
  },
  fontWeights: {
    regular: 400,
    emphasis: 600,
  },
  spacing: {
    1: '4px',
    2: '8px',
    3: '12px',
    4: '16px',
    5: '24px',
    6: '32px',
    7: '48px',
  },
  button: {
    padding: '12px 16px',
  },
  touchTarget: {
    min: '44px',
  },
  focusRing: {
    width: '2px',
    color: colors.primary,
  },
  radii: {
    button: '0px',
    input: '0px',
    card: '0px',
    badge: '2px',
  },
} as const

export type Tokens = typeof tokens

// 대비 검사 대상 색 쌍(테스트 메타데이터, CSS 변수로 만들지 않는다)
export type ColorPair = {
  readonly name: string
  readonly fg: string
  readonly bg: string
}

// 글자 쌍: WCAG 1.4.3 기준 4.5:1 이상
export const textPairs: readonly ColorPair[] = [
  { name: 'ink/canvas', fg: colors.ink, bg: colors.canvas },
  { name: 'ink/surface1', fg: colors.ink, bg: colors.surface1 },
  { name: 'inkMuted/canvas', fg: colors.inkMuted, bg: colors.canvas },
  { name: 'inkMuted/surface1', fg: colors.inkMuted, bg: colors.surface1 },
  { name: 'onPrimary/primary', fg: colors.onPrimary, bg: colors.primary },
  { name: 'onPrimary/primaryPressed', fg: colors.onPrimary, bg: colors.primaryPressed },
  { name: 'link primary/canvas', fg: colors.primary, bg: colors.canvas },
  { name: 'redText/redBg', fg: colors.redText, bg: colors.redBg },
  { name: 'yellowText/yellowBg', fg: colors.yellowText, bg: colors.yellowBg },
  { name: 'passText/passBg', fg: colors.passText, bg: colors.passBg },
  { name: 'phraseText/phraseBg', fg: colors.phraseText, bg: colors.phraseBg },
  { name: 'onPrimary/dangerFill', fg: colors.onPrimary, bg: colors.dangerFill },
]

// 비글자 쌍: WCAG 1.4.11 기준 3:1 이상
export const nonTextPairs: readonly ColorPair[] = [
  { name: 'controlBorder/canvas', fg: colors.controlBorder, bg: colors.canvas },
  { name: 'controlBorder/surface1', fg: colors.controlBorder, bg: colors.surface1 },
  { name: 'focusRing/canvas', fg: colors.primary, bg: colors.canvas },
  { name: 'focusRing/surface1', fg: colors.primary, bg: colors.surface1 },
]
