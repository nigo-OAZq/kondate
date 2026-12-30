import { describe, expect, it } from 'vitest'
import { stapleRows } from './staples'
import type { Staple, StapleState } from './types'

const staple = (name: string, state: StapleState, id = name): Staple => ({
  id,
  name,
  amount: '1袋',
  section: 'pantry',
  state,
  updatedAt: '',
})
describe('買い物リストに出す常備品', () => {
  const bought = [{ id: '卵', name: '卵', amount: '1袋', section: 'dairy' as const, from: 'low' as const }]
  const rows = (staples: Staple[], b = bought) =>
    stapleRows(staples, b).map((r) => `${r.name}${r.checked ? '✓' : ''}`)

  it('足りない物だけが出る', () => {
    const staples = [staple('卵', 'have'), staple('塩', 'low'), staple('酢', 'out')]
    expect(rows(staples, []).sort()).toEqual(['塩', '酢'].sort())
  })
  it('買った物はチェック付きで残り、また足りなくなったら買う物に戻る', () => {
    expect(rows([staple('卵', 'have')])).toEqual(['卵✓'])
    expect(rows([staple('卵', 'out')])).toEqual(['卵'])
  })
  it('登録を消しても、買った記録は残る', () => {
    expect(rows([])).toEqual(['卵✓'])
  })
})
