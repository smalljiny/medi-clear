// 이 PC 기억: 병동 전화·마지막 언어만 localStorage에 둔다(스펙 §3.1, PRD FR-01)
import { useSyncExternalStore } from 'react'
import { z } from 'zod'
import { LangSchema } from '../domain/index.ts'
import type { Prefs } from './state.ts'

export type { Prefs }

export const PREFS_KEY = 'mediclear.prefs'

// lang은 따로 검사해 허용 밖 값이면 그 항목만 버린다
const StoredPrefsSchema = z.object({
  wardPhone: z.string().optional(),
  lang: z.unknown().optional(),
})

const EMPTY: Prefs = Object.freeze({})

/** 저장된 글을 읽는다. 없거나 깨졌거나 모양이 다르면 빈 값이다 */
export function parsePrefs(raw: string | null): Prefs {
  if (raw === null) return EMPTY
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return EMPTY
  }
  const parsed = StoredPrefsSchema.safeParse(json)
  if (!parsed.success) return EMPTY
  const { wardPhone } = parsed.data
  const lang = LangSchema.safeParse(parsed.data.lang)
  return {
    ...(wardPhone === undefined ? {} : { wardPhone }),
    ...(lang.success ? { lang: lang.data } : {}),
  }
}

// 저장소 접근이 막힌 환경(사생활 모드 등)에서는 없는 것으로 본다
function readRaw(): string | null {
  try {
    return localStorage.getItem(PREFS_KEY)
  } catch {
    return null
  }
}

// useSyncExternalStore는 같은 값이면 같은 객체를 받아야 하므로 원문 글로 캐시한다
let cachedRaw: string | null | undefined
let cachedPrefs: Prefs = EMPTY

/** 지금 기억한 값을 한 번 읽는다(구독하지 않음) */
export function readPrefs(): Prefs {
  const raw = readRaw()
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cachedPrefs = parsePrefs(raw)
  }
  return cachedPrefs
}

const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

/** 기억한 값에 patch를 합쳐 저장하고 구독자에게 알린다(구독 없이 저장만 할 때 바로 쓴다) */
export function savePrefs(patch: Prefs): void {
  const next = { ...readPrefs(), ...patch }
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next))
  } catch {
    // 저장하지 못해도 화면은 계속 쓴다
  }
  for (const listener of listeners) listener()
}

/** [기억한 값, 일부를 고쳐 저장하는 함수] */
export function usePrefs(): readonly [Prefs, (patch: Prefs) => void] {
  const prefs = useSyncExternalStore(subscribe, readPrefs, readPrefs)
  return [prefs, savePrefs]
}
