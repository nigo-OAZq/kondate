import { describe, expect, it } from 'vitest'
import { remnantMarks } from './remnants'
import { namesOf } from './sameNames'
import { buildRows, EMPTY_SHOPPING, formatLine } from './shopping'
import type { Dish, Ingredient } from './types'

const { keyOf } = namesOf([{ names: ['しょうゆ', '醤油'] }], [])
const remnant = (name: string, note = '') => ({ id: name + note, name, note, updatedAt: 't' })
const marks = (names: string[], ...remnants: ReturnType<typeof remnant>[]) =>
  remnantMarks(names, remnants, keyOf)

describe('使いかけの印', () => {
  it('ひとことがあればカッコに入れ、空なら付けない', () => {
    expect(marks(['タコミートシーズニング'], remnant('タコミートシーズニング', '半分'))).toEqual(['家に使いかけあり（半分）'])
    expect(marks(['春巻きの皮'], remnant('春巻きの皮'))).toEqual(['家に使いかけあり'])
  })
  it('「同じ物」と、ひらがな・カタカナの違いも見比べる。名前の一部が同じだけでは付けない', () => {
    expect(marks(['しょうゆ'], remnant('醤油', '少し'))).toEqual(['家に使いかけあり（少し）'])
    expect(marks(['キャベツ'], remnant('きゃべつ'))).toEqual(['家に使いかけあり'])
    expect(marks(['ごま油'], remnant('ごま'))).toEqual([])
    expect(marks(['ごま'], remnant('ごま油'))).toEqual([])
  })
  it('候補が2つ以上なら、どの候補かも出す', () => {
    expect(marks(['豚肉', '牛肉'], remnant('豚肉', '半分'))).toEqual(['家に豚肉の使いかけあり（半分）'])
    expect(marks(['豚肉', '牛肉'], remnant('牛肉'), remnant('豚肉', '半分'))).toEqual([
      '家に豚肉の使いかけあり（半分）',
      '家に牛肉の使いかけあり',
    ])
  })
  it('圏外で同じ物が2つできたときは、両方のひとことを出す', () => {
    expect(marks(['しょうゆ'], remnant('しょうゆ', '半分'), remnant('醤油'), remnant('醤油', '1本'))).toEqual([
      '家に使いかけあり（半分、1本）',
    ])
  })
})

describe('買い物リストの行に付く印', () => {
  const ingredients: Ingredient[] = ['豚肉', '牛肉'].map((name) => ({ id: name, name, section: 'meat', updatedAt: '' }))
  const dish: Dish = {
    id: 'd',
    name: 'カレー',
    createdAt: '',
    updatedAt: '',
    items: [{ id: 'x', ingredientId: '豚肉', quantity: { kind: 'number', value: 300, unit: 'g' }, others: [{ name: '牛肉', section: 'meat' }] }],
  }
  const rows = (to: string | null) =>
    buildRows(
      [{ id: 's', dishId: 'd', until: '2027-01-08' }],
      { dishes: [dish], ingredients, weights: [], same: { groups: [] } },
      { ...EMPTY_SHOPPING, choices: { s: { x: { to, mark: '豚肉', was: [] } } } },
      [],
    ).listed.map((r) => [`${r.name} ${formatLine(r)}`, ...remnantMarks(r.options ?? [r.name], [remnant('豚肉', '半分')], keyOf)])

  it('決めていない間は、どの候補かを出す。選んだ後は、選んだ材料だけを見る', () => {
    expect(rows(null)).toEqual([['豚肉か牛肉 300g', '家に豚肉の使いかけあり（半分）']])
    expect(rows('豚肉')).toEqual([['豚肉 300g', '家に使いかけあり（半分）']])
    expect(rows('牛肉')).toEqual([['牛肉 300g']])
  })
})
