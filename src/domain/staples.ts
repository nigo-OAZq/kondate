import type { BoughtStaple, SectionId, Staple, StapleState } from './types'

export const STAPLE_STATES: { id: StapleState; label: string }[] = [
  { id: 'have', label: 'ある' },
  { id: 'low', label: '少ない' },
  { id: 'out', label: 'なくなった' },
]

export const needsBuying = (staple: Pick<Staple, 'state'>) => staple.state !== 'have'

/** 買い物リストに出す常備品の1行 */
export interface StapleRow {
  id: string
  name: string
  amount: string
  section: SectionId
  checked: boolean
}

/** 足りない常備品と、買ってまだ消していない常備品。買った後にまた足りなくなった物は、買う物として出す */
export function stapleRows(
  staples: Staple[],
  bought: BoughtStaple[],
): StapleRow[] {
  const toBuy = staples.filter(needsBuying)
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
