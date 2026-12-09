// WCAG 2.x 상대 휘도 기반 대비율 계산
// 입력은 '#' 뒤에 16진수 여섯 자리가 오는 색 문자열만 받는다(대소문자 무관)

const HEX_COLOR = /^#[0-9a-f]{6}$/i

// sRGB 채널 값(0~255)을 선형 값(0~1)으로 바꾼다
function linearize(channel: number): number {
  const s = channel / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(hex: string): number {
  if (!HEX_COLOR.test(hex)) {
    throw new Error(`Invalid hex color: "${hex}"`)
  }
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) =>
    linearize(Number.parseInt(hex.slice(i, i + 2), 16)),
  )
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

// 두 색의 대비율(1~21). 인자 순서와 무관하게 밝은 쪽을 분자로 둔다
export function contrastRatio(fg: string, bg: string): number {
  const a = relativeLuminance(fg)
  const b = relativeLuminance(bg)
  const lighter = Math.max(a, b)
  const darker = Math.min(a, b)
  return (lighter + 0.05) / (darker + 0.05)
}
