import { describe, expect, it } from 'vitest'
import { EMPTY_SHOPPING, type ShoppingLine } from './shopping'
import { splitLines, stapleRows } from './staples'
import type { Staple, StapleState } from './types'

const staple = (name: string, state: StapleState, id = name): Staple => ({
  id,
  name,
  amount: '1袋',
  section: 'pantry',
  state,
  updatedAt: '',
})
const line = (name: string, amount: number, unit = '個'): ShoppingLine => ({
  key: name + unit,
  name,
  section: 'pantry',
  measure: { unit, amount },
})
const split = (lines: ShoppingLine[], staples: Staple[], shopping = {}, finished = false) => {
  const { listed, home } = splitLines(lines, { ...EMPTY_SHOPPING, ...shopping }, staples, finished)
  return { listed: listed.map((l) => l.line.key), home: home.map((l) => l.key) }
}
const egg = line('卵', 3)

describe('献立の材料と同じ名前の常備品', () => {
  it('「ある」なら「家にある物」に入り、足りなければリストに出る', () => {
    expect(split([egg], [staple('卵', 'have')])).toEqual({ listed: [], home: ['卵個'] })
    for (const state of ['low', 'out'] as const) {
      expect(split([egg], [staple('卵', state)])).toEqual({ listed: ['卵個'], home: [] })
    }
  })
  it('その週だけ「戻す」にした材料は、リストに出る', () => {
    expect(split([egg], [staple('卵', 'have')], { needed: ['卵'] }).listed).toEqual(['卵個'])
  })
  it('チェックした行は残り、同じ材料の別の単位の行だけが移る', () => {
    const checks = [{ name: '卵', unit: '個', amount: 3 }]
    expect(split([egg, line('卵', 1, 'パック')], [staple('卵', 'have')], { checks })).toEqual({
      listed: ['卵個'],
      home: ['卵パック'],
    })
  })
  it('自分で「家にある」にした材料は、チェックや常備品の状態に関係なく移る', () => {
    const checks = [{ name: '卵', unit: '個', amount: 3 }]
    const shopping = { atHome: ['卵'], checks }
    expect(split([egg], [staple('卵', 'out')], shopping).home).toEqual(['卵個'])
  })
  it('終わった週では自動で移さない', () => {
    expect(split([egg], [staple('卵', 'have')], {}, true).listed).toEqual(['卵個'])
  })
  it('同じ名前が2つあれば、片方でも足りないときは買う', () => {
    const staples = [staple('卵', 'out', 'a'), staple('卵', 'have', 'b')]
    expect(split([egg], staples).listed).toEqual(['卵個'])
  })
})

describe('買い物リストに出す常備品', () => {
  const bought = [{ id: '卵', name: '卵', amount: '1袋', section: 'dairy' as const, from: 'low' as const }]
  const rows = (staples: Staple[], b = bought, finished = false) =>
    stapleRows(staples, b, finished).map((r) => `${r.name}${r.checked ? '✓' : ''}`)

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
  it('終わった週には、買った物だけが出る', () => {
    expect(rows([staple('卵', 'out'), staple('塩', 'out')], bought, true)).toEqual(['卵✓'])
  })
})
