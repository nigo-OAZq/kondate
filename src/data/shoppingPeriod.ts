import type { Period } from '../domain/shopping'

/** 買い物リストの期間の絞り込みは、2人で共有せず、端末ごとに覚える */
const KEY = 'kondate-shopping-period'

const dayOf = (value: unknown) => (typeof value === 'string' ? value : undefined)

export const localPeriod = {
  get(): Period | undefined {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) ?? 'null')
      return value ? { from: dayOf(value.from), to: dayOf(value.to) } : undefined
    } catch {
      return undefined
    }
  },
  set(value: Period | undefined): void {
    if (value) localStorage.setItem(KEY, JSON.stringify(value))
    else localStorage.removeItem(KEY)
  },
}
