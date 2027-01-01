import { describe, expect, it } from 'vitest'
import { choiceWarning, groupSlots, picksOf, slotsOf, withOthers } from './choices'
import { changeSection, parseForm, renameRow, type FormRow } from './dishForm'
import { parseReadRecipe, toRows } from './recipe'
import { namesOf } from './sameNames'
import { searcher, wordsOf } from './search'
import { EMPTY_SHOPPING, buildRows, formatLine } from './shopping'
import type { Dish, Ingredient, NameGroup, Shopping, Weight } from './types'

const ingredients: Ingredient[] = [
  { id: 'p', name: '豚肉', section: 'meat', updatedAt: '' },
  { id: 'b', name: '牛肉', section: 'frozen', updatedAt: '' },
]
const to = (name: string) => ({ to: name, mark: '豚肉', was: [] })
const dish = (id: string, names: string[], value = 300, unit = 'g'): Dish => ({
  id,
  name: id,
  items: [
    {
      id: `${id}0`,
      ingredientId: ingredients.find((i) => i.name === names[0])!.id,
      quantity: { kind: 'number', value, unit },
      others: names.slice(1).map((name) => ({ name, section: 'meat' })),
    },
  ],
  createdAt: '',
  updatedAt: '',
})
const build = (
  dishes: Dish[],
  { choices = {}, groups = [], weights = [] }: { choices?: Shopping['choices']; groups?: NameGroup[]; weights?: Weight[] } = {},
) =>
  buildRows(
    dishes.map((d) => ({ id: d.id, dishId: d.id, until: '' })),
    { dishes, ingredients, weights, same: { groups } },
    { ...EMPTY_SHOPPING, choices },
    [],
  ).listed
const show = (...args: Parameters<typeof build>) => build(...args).map((r) => `${r.name} ${formatLine(r)}`)

describe('決めていない行', () => {
  const a = dish('a', ['豚肉', '牛肉'])
  const b = dish('b', ['牛肉', '豚肉'], 200)

  it('候補の顔ぶれが同じなら、順番が違っても合算する。売り場は先に出た料理の1つ目', () => {
    expect(show([a, b])).toEqual(['豚肉か牛肉 500g'])
    expect(build([a, b])[0]!.section).toBe('meat')
    expect(build([b, a])[0]).toMatchObject({ name: '牛肉か豚肉', section: 'frozen' })
  })
  it('顔ぶれか単位が違えば、別の行にする', () => {
    expect(show([a, dish('c', ['豚肉', '牛肉', '鶏肉']), dish('d', ['豚肉', '牛肉'], 1, '枚')])).toEqual([
      '豚肉か牛肉 300g',
      '豚肉か牛肉 1枚',
      '豚肉か牛肉か鶏肉 300g',
    ])
  })
  it('目安の重さは、選んだ後だけ使う', () => {
    const weights = [{ name: '豚肉', unit: '枚', grams: 100 }]
    expect(show([a], { weights })).toEqual(['豚肉か牛肉 300g'])
    expect(show([a], { weights, choices: { a: { a0: to('豚肉') } } })).toEqual(['豚肉 約3枚（300g）'])
  })
  it('名前には「同じ物」の代表を使う。候補どうしが同じ物なら普通の材料になる', () => {
    expect(show([a], { groups: [{ names: ['豚', '豚肉'] }] })).toEqual(['豚か牛肉 300g'])
    expect(show([a], { groups: [{ names: ['牛肉', '豚肉'] }] })).toEqual(['牛肉 300g'])
  })
  it('知らない名前を選んであれば、まだ決めていないとみなす', () => {
    expect(show([a], { choices: { a: { a0: to('鶏肉') } } })).toEqual(['豚肉か牛肉 300g'])
  })
})

describe('選ぶ所', () => {
  const names = namesOf([], ingredients)
  const slots = (choices: Shopping['choices']) =>
    ['x', 'y'].flatMap((id) => slotsOf(id, dish('a', ['豚肉', '牛肉']), ingredients, choices, names, new Set(['牛肉'])))

  it('まとめて選べ、献立によって違えば、どれも選んでいない形にする', () => {
    expect(groupSlots(slots({}))).toMatchObject([{ chosen: null, options: [{ stocked: false }, { stocked: true }] }])
    expect(groupSlots(slots({ x: { a0: to('牛肉') } }))[0]!.chosen).toBeUndefined()
    expect(groupSlots(slots({ x: { a0: to('牛肉') }, y: { a0: to('牛肉') } }))[0]!.chosen).toBe('牛肉')
  })
  it('確かめるのは、買った候補から別の候補へ変えるときだけ', () => {
    const choices = { x: { a0: to('豚肉') } }
    const bought = { ...EMPTY_SHOPPING, choices, sources: { x: { until: '', home: {}, items: { 'c["豚肉","g"]': { checked: 300 } } } } }
    const group = groupSlots(slots({ x: { a0: to('豚肉') } }))[0]!
    expect(choiceWarning(picksOf(group, '牛肉'), bought, names.keyOf)).toContain('「豚肉」')
    expect(choiceWarning(picksOf(group, null), bought, names.keyOf)).toBeUndefined()
    expect(choiceWarning(picksOf(group, '牛肉'), EMPTY_SHOPPING, names.keyOf)).toBeUndefined()
  })
})

it('一覧から消えた候補の材料を補う', () => {
  expect(withOthers([dish('a', ['豚肉', '牛肉'])], ingredients)).toBe(ingredients)
  expect(withOthers([dish('a', ['豚肉', '鶏肉', '豚肉'])], ingredients).map((i) => i.name)).toEqual(['豚肉', '牛肉', '鶏肉'])
})
it('どの候補の名前でも料理が見つかる', () => {
  const words = wordsOf(dish('カレー', ['豚肉', '牛肉']), ingredients)
  expect(['豚肉', '牛肉', '鶏肉'].map((q) => searcher(q, [])(words))).toEqual([true, true, false])
})

describe('登録画面', () => {
  const names = namesOf([{ names: ['牛肉', 'ビーフ'] }], ingredients)
  const field = (key: string, name: string) => ({ key, name, section: 'produce' as const, chosenSection: 'produce' as const })
  const row = (...others: string[]): FormRow => ({
    ...field('a', '牛肉'),
    amount: '1',
    unit: '枚',
    others: others.map((name, i) => field(`o${i}`, name)),
  })
  const parse = (rows: FormRow[]) => parseForm({ name: '料理', kind: 'main', url: '', memo: '', rows }, undefined, names.keyOf)

  it('空の候補は無視し、同じ物が2つあれば断る', () => {
    expect(parse([row('', '豚肉')]).draft!.items[0]!.others).toEqual([{ name: '豚肉', section: 'produce' }])
    expect(parse([row('')]).draft!.items[0]).not.toHaveProperty('others')
    expect(parse([row('ビーフ')]).errors!.rows.a!.name).toContain('ビーフ')
  })
  it('1つ目の名前が空なら、候補だけを黙って捨てない', () => {
    expect(parse([{ ...row('豚肉'), name: '', amount: '', unit: '' }]).errors!.rows.a!.name).toBeDefined()
  })
  it('候補の売り場も、登録済みの材料や、ほかの行とそろえる', () => {
    expect(renameRow([row('')], 'o0', '豚肉', names)[0]!.others![0]).toMatchObject({ name: '豚肉', section: 'meat' })
    const changed = changeSection([row('ビーフ')], 'o0', 'fish', names)
    expect([changed[0]!.section, changed[0]!.others![0]!.section]).toEqual(['fish', 'fish'])
  })
  it('読み取った候補を入れる。同じ物は1つにする', () => {
    const text = JSON.stringify({
      name: 'カレー',
      items: [{ name: '牛肉', amount: 1, others: [{ name: 'ビーフ' }, { name: '豚肉', section: 'other' }, { name: '' }, 3] }],
    })
    const rows = toRows(parseReadRecipe(text)!, names)
    expect(rows[0]!.others!.map((o) => [o.name, o.section])).toEqual([['豚肉', 'meat']])
  })
})
