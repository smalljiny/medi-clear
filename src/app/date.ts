// 화면 공통 날짜 도우미

/** 현지 시각 기준 오늘 날짜(YYYY-MM-DD). toISOString은 UTC라 쓰지 않는다 */
export function todayLocal(now: Date = new Date()): string {
  const yyyy = String(now.getFullYear()).padStart(4, '0')
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}
