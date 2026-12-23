import { describe, expect, it } from 'vitest'
import {
  buildLines,
  checkState,
  completeSectionOrder,
  formatLine,
  moveInOrder,
  type ShoppingLine,
} from './shopping'
import { SECTIONS, type Check, type Dish, type Ingredient, type Quantity, type Week } from './types'

const START = '2026-12-27'
const num = (value: number, unit: string): Quantity => ({ kind: 'number', value, unit })
const text = (t: string): Quantity => ({ kind: 'text', text: t })

const ingredients: Ingredient[] = [
  { id: 'onion', name: '玉ねぎ', section: 'produce', updatedAt: '' },
  { id: 'egg', name: '卵', section: 'dairy', updatedAt: '' },
  { id: 'soy', name: 'しょうゆ', section: 'pantry', updatedAt: '' },
]

const dish = (id: string, servings: number, items: [string, Quantity][]): Dish => ({
  id,
  name: id,
  servings,
  items: items.map(([ingredientId, quantity], i) => ({ id: `${id}${i}`, ingredientId, quantity })),
  createdAt: '',
  updatedAt: '',
})

const week = (meals: [dishId: string, servings: number, date?: string][]): Week => ({
  id: 'w',
  startDate: START,
  meals: meals.map(([dishId, servings, date = START], i) => ({
    id: String(i),
    dishId,
    servings,
    date,
  })),
  createdAt: '',
  updatedAt: '',
})

const list = (w: Week, dishes: Dish[]) =>
  buildLines(w, dishes, ingredients).map((l) => `${l.name} ${formatLine(l)}`)

describe('合算と人数計算', () => {
  const one = dish('one', 2, [['onion', num(1, '個')]])
  const two = dish('two', 2, [['onion', num(2, '個')]])

  it('玉ねぎ1個と2個は、3個の1行になる', () => {
    expect(list(week([['one', 2], ['two', 2, '2026-12-30']]), [one, two])).toEqual(['玉ねぎ 3個'])
  })
  it('2人分で1個の料理を4人分にすると、2個になる', () => {
    expect(list(week([['one', 4]]), [one])).toEqual(['玉ねぎ 2個'])
  })
  it('2人分で卵1個の料理を3人分にすると、切り上げずに1.5個になる', () => {
    expect(list(week([['egg', 3]]), [dish('egg', 2, [['egg', num(1, '個')]])])).toEqual([
      '卵 1.5個',
    ])
  })
  it('同じ料理を別の日に選ぶと、人数ごとに足す', () => {
    expect(list(week([['one', 2], ['one', 1, '2026-12-28']]), [one])).toEqual(['玉ねぎ 1.5個'])
  })
  it('単位が違えば別の行、数量なしは「適量」の1行にまとめる', () => {
    const a = dish('a', 2, [
      ['onion', num(2, '個')],
      ['onion', num(100, 'g')],
      ['soy', num(2, '大さじ')],
      ['soy', text('少々')],
    ])
    const b = dish('b', 2, [['soy', text('適量')]])
    expect(list(week([['a', 2], ['b', 4]]), [a, b]).sort()).toEqual(
      ['しょうゆ 大さじ2', 'しょうゆ 適量', '玉ねぎ 100g', '玉ねぎ 2個'].sort(),
    )
  })
  it('7日間から外れた日の料理は入らない', () => {
    const w = week([['one', 2, '2026-12-26'], ['two', 2, '2027-01-02'], ['one', 2, '2027-01-03']])
    expect(list(w, [one, two])).toEqual(['玉ねぎ 2個'])
  })
  it('割り切れない数は、元の値で足してから小数第2位に丸める', () => {
    const third = dish('third', 3, [['onion', num(1, '個')]])
    expect(list(week([['third', 2]]), [third])).toEqual(['玉ねぎ 0.67個'])
    expect(
      list(week([['third', 1], ['third', 1, '2026-12-28'], ['third', 1, '2026-12-29']]), [third]),
    ).toEqual(['玉ねぎ 1個'])
  })
  it('四捨五入の境目でも誤差で切り捨てない', () => {
    expect(formatLine({ measure: { unit: 'g', amount: 1.005 } })).toBe('1.01g')
  })
})

describe('チェックが外れる条件', () => {
  const line = (amount: number | null): ShoppingLine => ({
    key: 'k',
    name: '玉ねぎ',
    section: 'produce',
    measure: amount === null ? null : { unit: '個', amount },
  })
  const checks: Check[] = [{ name: '玉ねぎ', unit: '個', amount: 3 }]

  it('増えたら外れ、前の量が分かる', () => {
    expect(checkState(line(4), checks)).toEqual({ checked: false, increasedFrom: '3個' })
  })
  it('同じか、減っただけなら残る', () => {
    expect(checkState(line(3), checks).checked).toBe(true)
    expect(checkState(line(2), checks).checked).toBe(true)
  })
  it('計算の誤差では外れない', () => {
    const third = 1 / 3
    expect(
      checkState(line(0.1 + 0.2), [{ name: '玉ねぎ', unit: '個', amount: 0.3 }]).checked,
    ).toBe(true)
    expect(
      checkState(line(1), [{ name: '玉ねぎ', unit: '個', amount: third + third + third }]).checked,
    ).toBe(true)
  })
  it('「適量」は残り、単位違いの行とは混ざらない', () => {
    expect(checkState(line(null), checks).checked).toBe(false)
    expect(checkState(line(null), [{ name: '玉ねぎ', unit: null, amount: null }]).checked).toBe(true)
  })
})

describe('売り場の順番', () => {
  const all = SECTIONS.map((s) => s.id)
  it('保存がなければ最初の並び。足りない分は補い、知らないものは捨てる', () => {
    expect(completeSectionOrder()).toEqual(all)
    expect(completeSectionOrder(['fish', 'unknown', 'fish']).slice(0, 2)).toEqual([
      'fish',
      'produce',
    ])
    expect(completeSectionOrder(['fish'])).toHaveLength(all.length)
  })
  it('上下に動き、端では動かない', () => {
    expect(moveInOrder(all, 'meat', -1).slice(0, 2)).toEqual(['meat', 'produce'])
    expect(moveInOrder(all, 'produce', 1).slice(0, 2)).toEqual(['meat', 'produce'])
    expect(moveInOrder(all, 'produce', -1)).toEqual(all)
    expect(moveInOrder(all, 'other', 1)).toEqual(all)
  })
})
