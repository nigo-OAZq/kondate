import { checkState, type ShoppingLine } from './shopping'
import type { BoughtStaple, SectionId, Shopping, Staple, StapleState } from './types'

export const STAPLE_STATES: { id: StapleState; label: string }[] = [
  { id: 'have', label: 'ある' },
  { id: 'low', label: '少ない' },
  { id: 'out', label: 'なくなった' },
]

export const needsBuying = (staple: Pick<Staple, 'state'>) => staple.state !== 'have'

export interface ListedLine {
  line: ShoppingLine
  checked: boolean
  increasedFrom?: string
}

/**
 * 献立の材料を、買う物と「家にある物」に分ける。
 * 同じ名前の常備品が「ある」なら、自動で「家にある物」に入れる。ただし、チェックした行は動かさない。
 * 終わった週では自動で分けない。今の常備品の状態で、過去のリストが変わってしまうため。
 */
export function splitLines(
  lines: ShoppingLine[],
  { checks, atHome, needed = [] }: Shopping,
  staples: Staple[],
  finished: boolean,
): { listed: ListedLine[]; home: ShoppingLine[] } {
  const stocked = new Set<string>()
  if (!finished) {
    for (const s of staples) if (!needsBuying(s) && !needed.includes(s.name)) stocked.add(s.name)
    // 圏外で同じ名前が2つ登録されたときは、どちらかが足りなければ買う
    for (const s of staples) if (needsBuying(s)) stocked.delete(s.name)
  }
  const listed: ListedLine[] = []
  const home: ShoppingLine[] = []
  for (const line of lines) {
    const state = checkState(line, checks)
    if (atHome.includes(line.name) || (!state.checked && stocked.has(line.name))) home.push(line)
    else listed.push({ line, ...state })
  }
  return { listed, home }
}

/** 買い物リストに出す常備品の1行 */
export interface StapleRow {
  id: string
  name: string
  amount: string
  section: SectionId
  checked: boolean
}

/** 足りない常備品と、この週で買った常備品。買った後にまた足りなくなった物は、買う物として出す */
export function stapleRows(
  staples: Staple[],
  bought: BoughtStaple[] = [],
  finished: boolean,
): StapleRow[] {
  const toBuy = finished ? [] : staples.filter(needsBuying)
  const toBuyIds = new Set(toBuy.map((s) => s.id))
  const row = ({ id, name, amount, section }: Omit<StapleRow, 'checked'>, checked: boolean) => ({
    id,
    name,
    amount,
    section,
    checked,
  })
  return [
    ...toBuy.map((s) => row(s, false)),
    ...bought.filter((b) => !toBuyIds.has(b.id)).map((b) => row(b, true)),
  ].sort((a, b) => a.name.localeCompare(b.name, 'ja') || (a.id < b.id ? -1 : 1))
}
