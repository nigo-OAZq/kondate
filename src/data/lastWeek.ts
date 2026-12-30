/** 最後に見ていた週は、2人で共有せず、端末ごとに覚える */
export interface LastWeek {
  get(): { weekId: string; updatedAt: string } | undefined
  set(value: { weekId: string; updatedAt: string } | undefined): void
}

const KEY = 'kondate-last-week'

export const localLastWeek: LastWeek = {
  get() {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) ?? 'null')
      return typeof value?.weekId === 'string' ? value : undefined
    } catch {
      return undefined
    }
  },
  set(value) {
    if (value) localStorage.setItem(KEY, JSON.stringify(value))
    else localStorage.removeItem(KEY)
  },
}
