import { describe, expect, it } from 'vitest'
import { homeKey, itemKey } from './itemKey'
import {
  EMPTY_SHOPPING,
  activePeriod,
  buildRows,
  completeSectionOrder,
  formatLine,
  moveInOrder,
  partsToSetAside,
  periodProblem,
  sourcesOf,
  type Period,
} from './shopping'
import {
  SECTIONS,
  type Dish,
  type Ingredient,
  type ItemMark,
  type NameGroup,
  type Quantity,
  type Shopping,
  type SourceMarks,
  type Staple,
  type StapleState,
  type Week,
  type Weight,
} from './types'

const START = '2026-12-27'
const NEXT = '2027-01-03'
const num = (value: number, unit: string): Quantity => ({ kind: 'number', value, unit })
const text = (t: string): Quantity => ({ kind: 'text', text: t })

const ingredients: Ingredient[] = [
  { id: 'onion', name: '玉ねぎ', section: 'produce', updatedAt: '' },
  { id: 'egg', name: '卵', section: 'dairy', updatedAt: '' },
  { id: 'soy', name: 'しょうゆ', section: 'pantry', updatedAt: '' },
]

const dish = (id: string, items: [string, Quantity][]): Dish => ({
  id,
  name: id,
  servings: 2,
  items: items.map(([ingredientId, quantity], i) => ({ id: `${id}${i}`, ingredientId, quantity })),
  createdAt: '',
  updatedAt: '',
})

/** 献立のIDは、開始日と何番目か（例: 2026-12-27/0） */
const week = (startDate: string, meals: [dishId: string, date?: string][], batches: string[] = []): Week => ({
  id: startDate,
  startDate,
  meals: meals.map(([dishId, date = startDate], i) => ({ id: `${startDate}/${i}`, dishId, date })),
  batches: batches.map((dishId) => ({ id: `${startDate}/${dishId}`, dishId, eaten: false, updatedAt: '' })),
  createdAt: '',
  updatedAt: '',
})
const staple = (name: string, state: StapleState, id = name): Staple => ({
  id,
  name,
  amount: '1袋',
  section: 'pantry',
  state,
  updatedAt: '',
})

const one = dish('one', [['onion', num(1, '個')]])
const two = dish('two', [['onion', num(2, '個')]])
const FIRST = `${START}/0`
const SECOND = `${START}/1`

interface Options {
  dishes?: Dish[]
  today?: string
  period?: Period
  sources?: Shopping['sources']
  staples?: Staple[]
  weights?: Weight[]
  groups?: NameGroup[]
  materials?: Ingredient[]
}
const build = (weeks: Week[], { dishes = [one, two], today = START, period, sources = {}, staples = [], weights = [], groups = [], materials = ingredients }: Options = {}) =>
  buildRows(sourcesOf(weeks, today, period), { dishes, ingredients: materials, weights, same: { groups } }, { ...EMPTY_SHOPPING, sources }, staples)
const show = (rows: ReturnType<typeof build>['listed']) =>
  rows.map((r) => `${r.name} ${formatLine(r)}${r.checked ? '✓' : ''}`)
const list = (weeks: Week[], options?: Options) => show(build(weeks, options).listed)

const mark = (items: Record<string, ItemMark>, home: SourceMarks['home'] = {}): SourceMarks => ({
  until: '',
  items,
  home,
})
const onion = (m: ItemMark) => mark({ [itemKey('玉ねぎ', '個')]: m })

describe('合算', () => {
  it('玉ねぎ1個と2個は、週をまたいでも3個の1行になる', () => {
    expect(list([week(START, [['one'], ['two', '2026-12-30']])])).toEqual(['玉ねぎ 3個'])
    expect(list([week(START, [['one']]), week(NEXT, [['two']])])).toEqual(['玉ねぎ 3個'])
  })
  it('同じ料理を別の日に選ぶと、その分だけ足す', () => {
    expect(list([week(START, [['one'], ['one', '2026-12-28']])])).toEqual(['玉ねぎ 2個'])
  })
  it('単位が違えば別の行、数量なしは「適量」の1行にまとめる', () => {
    const a = dish('a', [
      ['onion', num(2, '個')],
      ['onion', num(100, 'g')],
      ['soy', num(2, '大さじ')],
      ['soy', text('少々')],
    ])
    const b = dish('b', [['soy', text('適量')]])
    expect(list([week(START, [['a'], ['b']])], { dishes: [a, b] }).sort()).toEqual(
      ['しょうゆ 大さじ2', 'しょうゆ 適量', '玉ねぎ 100g', '玉ねぎ 2個'].sort(),
    )
  })
  it('割り切れない数は、元の値で足してから小数第2位に丸める', () => {
    const third = dish('third', [['onion', num(1 / 3, '個')]])
    const meals = [START, '2026-12-28', '2026-12-29'].map((date): [string, string] => ['third', date])
    expect(list([week(START, meals.slice(0, 2))], { dishes: [third] })).toEqual(['玉ねぎ 0.67個'])
    expect(list([week(START, meals)], { dishes: [third] })).toEqual(['玉ねぎ 1個'])
  })
  it('四捨五入の境目でも誤差で切り捨てない', () => {
    expect(formatLine({ measure: { unit: 'g', amount: 1.005 } })).toBe('1.01g')
  })
})

describe('目安の重さでの合算', () => {
  const weights = [{ name: '玉ねぎ', unit: '個', grams: 200 }]
  const grams = dish('grams', [['onion', num(100, 'g')]])
  const dishes = [one, two, grams]
  const all = (...ids: string[]) => [
    week(START, ids.map((id, i): [string, string] => [id, `2026-12-${27 + i}`])),
  ]

  it('グラムを個数に直して合算し、全部の重さも出す', () => {
    expect(list(all('one', 'grams'), { dishes, weights })).toEqual(['玉ねぎ 約1.5個（300g）'])
    expect(list(all('grams', 'one'), { dishes, weights })).toEqual(['玉ねぎ 約1.5個（300g）'])
    expect(list(all('grams'), { dishes, weights })).toEqual(['玉ねぎ 約0.5個（100g）'])
  })
  it('個数だけなら今までどおり。目安がなければ、グラムのまま別の行', () => {
    expect(list(all('one', 'two'), { dishes, weights })).toEqual(['玉ねぎ 3個'])
    expect(list(all('one', 'grams'), { dishes }).sort()).toEqual(['玉ねぎ 100g', '玉ねぎ 1個'].sort())
  })
  it('同じ料理に個数とグラムがあっても1行になる。「適量」は別の行のまま', () => {
    const mixed = dish('mixed', [
      ['onion', num(1, '玉')],
      ['onion', num(0.1, 'kg')],
      ['onion', text('少々')],
    ])
    expect(list(all('mixed'), { dishes: [mixed], weights })).toEqual([
      '玉ねぎ 約1.5個（300g）',
      '玉ねぎ 適量',
    ])
  })
  it('チェックした後に増えた分は、個数に直して別の行に出る', () => {
    const sources = { [FIRST]: onion({ checked: 1 }) }
    expect(list(all('one', 'grams'), { dishes, weights, sources })).toEqual([
      '玉ねぎ 1個✓',
      '玉ねぎ 約0.5個（100g）',
    ])
  })
  it('チェックは、目安を変えても消しても残る', () => {
    const key = itemKey('玉ねぎ', 'g')
    const options = { dishes, sources: { [FIRST]: mark({ [key]: { checked: 100 } }) } }
    expect(list(all('grams'), { ...options, weights })).toEqual(['玉ねぎ 約0.5個（100g）✓'])
    const heavier = [{ ...weights[0]!, grams: 300 }]
    expect(list(all('grams'), { ...options, weights: heavier })).toEqual(['玉ねぎ 約0.33個（100g）✓'])
    expect(list(all('grams'), options)).toEqual(['玉ねぎ 100g✓'])
  })
})

describe('載せる献立', () => {
  it('7日間から外れた日と、過ぎた日の料理は入らない。今日の分は入る', () => {
    const w = week(START, [['one', '2026-12-26'], ['one', '2027-01-02'], ['one', NEXT]])
    expect(list([w])).toEqual(['玉ねぎ 1個'])
    const days = week(START, [['one'], ['two', '2026-12-28']])
    expect(list([days], { today: '2026-12-28' })).toEqual(['玉ねぎ 2個'])
    expect(list([days], { today: '2026-12-29' })).toEqual([])
  })
  it('作り置きは、その週が終わるまで入る', () => {
    const w = week(START, [], ['two'])
    expect(list([w], { today: '2027-01-02' })).toEqual(['玉ねぎ 2個'])
    expect(list([w], { today: NEXT })).toEqual([])
  })
  it('期間で絞ると、その間の献立と、少しでも重なる週の作り置きだけが入る', () => {
    const weeks = [
      week(START, [['one'], ['one', '2026-12-30'], ['one', '2027-01-02']]),
      week(NEXT, [['one']], ['two']),
    ]
    expect(list(weeks)).toEqual(['玉ねぎ 6個'])
    expect(list(weeks, { period: { to: '2026-12-30' } })).toEqual(['玉ねぎ 2個'])
    expect(list(weeks, { period: { from: '2026-12-30', to: '2027-01-02' } })).toEqual(['玉ねぎ 2個'])
    expect(list(weeks, { period: { from: '2026-12-28' } })).toEqual(['玉ねぎ 5個'])
    expect(list(weeks, { period: { from: '2027-01-09' } })).toEqual(['玉ねぎ 2個'])
    expect(list(weeks, { period: { from: '2027-01-02', to: NEXT } })).toEqual(['玉ねぎ 4個'])
  })
  it('始まりの日が過ぎていても、過ぎた献立は入らない', () => {
    const w = week(START, [['one'], ['two', '2026-12-28']])
    expect(list([w], { today: '2026-12-28', period: { from: START, to: '2026-12-28' } })).toEqual([
      '玉ねぎ 2個',
    ])
  })
  it('終わりの日が過ぎた期間は、全部に戻る', () => {
    const period = { from: '2026-12-28', to: '2026-12-30' }
    expect(activePeriod(period, START)).toEqual(period)
    expect(activePeriod(period, '2026-12-30')).toEqual({ from: undefined, to: '2026-12-30' })
    expect(activePeriod(period, '2026-12-31')).toBeUndefined()
    expect(activePeriod({ from: '2026-12-28' }, '2026-12-28')).toBeUndefined()
    expect(activePeriod(undefined, START)).toBeUndefined()
  })
  it('おかしな期間は断る', () => {
    expect(periodProblem({}, START)).not.toBeNull()
    expect(periodProblem({ to: '2026-12-26' }, START)).not.toBeNull()
    expect(periodProblem({ from: '2026-12-30', to: '2026-12-29' }, START)).not.toBeNull()
    expect(periodProblem({ from: '2026-12-30', to: '2026-12-30' }, START)).toBeNull()
    expect(periodProblem({ to: START }, START)).toBeNull()
  })
})

describe('チェックと、買って消した分', () => {
  const both = [week(START, [['one'], ['two', '2026-12-28']])]

  it('チェックした後に足した献立の分は、別の行に出る', () => {
    const { listed } = build(both, { sources: { [FIRST]: onion({ checked: 1 }) } })
    expect(show(listed)).toEqual(['玉ねぎ 1個✓', '玉ねぎ 2個'])
    expect(listed.map((r) => r.added)).toEqual([false, true])
    expect(new Set(listed.map((r) => r.key)).size).toBe(2)
  })
  it('チェックした後に料理の分量が増えたら、増えた分だけが別の行に出る。減れば減る', () => {
    const weeks = [week(START, [['two']])]
    expect(list(weeks, { sources: { [FIRST]: onion({ checked: 0.5 }) } })).toEqual([
      '玉ねぎ 0.5個✓',
      '玉ねぎ 1.5個',
    ])
    expect(list(weeks, { sources: { [FIRST]: onion({ checked: 5 }) } })).toEqual(['玉ねぎ 2個✓'])
  })
  it('買って消した献立の分は、分量が増えても出ない。ほかの献立の分は出る', () => {
    const sources = { [FIRST]: onion({ checked: 0.5, bought: 0.5, done: { at: '3', seen: '', others: [] } }) }
    expect(list(both, { sources })).toEqual(['玉ねぎ 2個'])
  })
  it('先に増えていたことを知らずに消したときは、増えた残りを出す。消した後に増えた分は出さない', () => {
    const weeks = [week(START, [['two']])]
    const sources = { [FIRST]: onion({ checked: 0.5, bought: 0.5, done: { at: '3', seen: '1', others: [] } }) }
    const edited = (updatedAt: string) => ({ dishes: [{ ...two, updatedAt }], sources })
    expect(list(weeks, edited('1'))).toEqual([])
    expect(list(weeks, edited('2'))).toEqual(['玉ねぎ 1.5個'])
    expect(list(weeks, edited('4'))).toEqual([])
  })
  it('増えた分を残して消したら、残りだけが出て、チェックできる', () => {
    const weeks = [week(START, [['two']])]
    expect(list(weeks, { sources: { [FIRST]: onion({ checked: 0.5, bought: 0.5 }) } })).toEqual([
      '玉ねぎ 1.5個',
    ])
    expect(list(weeks, { sources: { [FIRST]: onion({ checked: 2, bought: 0.5 }) } })).toEqual([
      '玉ねぎ 1.5個✓',
    ])
  })
  it('計算の誤差では、残りの行が出ない', () => {
    const d = dish('d', [['onion', num(0.1, '個')], ['onion', num(0.2, '個')]])
    const options = { dishes: [d], sources: { [FIRST]: onion({ checked: 0.3 }) } }
    expect(list([week(START, [['d']])], options)).toEqual(['玉ねぎ 0.3個✓'])
  })
  it('「適量」の行は、数のある行と混ざらない', () => {
    const d = dish('d', [['onion', num(1, '個')], ['onion', text('少々')]])
    const sources = { [FIRST]: mark({ [itemKey('玉ねぎ', null)]: { checked: 1 } }) }
    expect(list([week(START, [['d']])], { dishes: [d], sources })).toEqual([
      '玉ねぎ 1個',
      '玉ねぎ 適量✓',
    ])
  })
})

describe('家にある物', () => {
  const weeks = [week(START, [['one'], ['two', '2026-12-28']])]
  const split = (options: Options) => {
    const { listed, home } = build(weeks, options)
    return { listed: show(listed), home: show(home) }
  }
  const home = (value: 'home' | 'buy') => mark({}, { [homeKey('玉ねぎ')]: value })

  it('印を付けた献立の分だけが移り、後から足した献立の分はリストに出る', () => {
    expect(split({ sources: { [FIRST]: home('home') } })).toEqual({
      listed: ['玉ねぎ 2個'],
      home: ['玉ねぎ 1個'],
    })
  })
  it('同じ名前の常備品が「ある」なら自動で移り、足りなければリストに出る', () => {
    expect(split({ staples: [staple('玉ねぎ', 'have')] })).toEqual({ listed: [], home: ['玉ねぎ 3個'] })
    for (const state of ['low', 'out'] as const) {
      expect(split({ staples: [staple('玉ねぎ', state)] }).listed).toEqual(['玉ねぎ 3個'])
    }
  })
  it('同じ名前の常備品が2つあれば、片方でも足りないときは買う', () => {
    const staples = [staple('玉ねぎ', 'out', 'a'), staple('玉ねぎ', 'have', 'b')]
    expect(split({ staples }).listed).toEqual(['玉ねぎ 3個'])
  })
  it('「戻す」にした献立の分は、常備品が「ある」でもリストに出る', () => {
    expect(split({ staples: [staple('玉ねぎ', 'have')], sources: { [FIRST]: home('buy') } })).toEqual({
      listed: ['玉ねぎ 1個'],
      home: ['玉ねぎ 2個'],
    })
  })
  it('チェックした分は、常備品が「ある」になっても動かない', () => {
    const sources = { [FIRST]: onion({ checked: 1 }) }
    expect(split({ staples: [staple('玉ねぎ', 'have')], sources })).toEqual({
      listed: ['玉ねぎ 1個✓'],
      home: ['玉ねぎ 2個'],
    })
  })
  it('押すと、単位違いの行もまとめて移す。ほかの行でチェックした分は動かさない', () => {
    const d = dish('d', [['onion', num(1, '個')], ['onion', num(50, 'g')]])
    const sources = { [FIRST]: onion({ checked: 1 }) }
    const { listed } = build([week(START, [['d'], ['d', '2026-12-28']])], { dishes: [d], sources })
    expect(show(listed)).toEqual(['玉ねぎ 100g', '玉ねぎ 1個✓', '玉ねぎ 1個'])
    const amounts = (row: (typeof listed)[number]) =>
      partsToSetAside(row, listed).map((p) => `${p.sourceId} ${p.amount}`)
    expect(amounts(listed[2]!)).toEqual([`${FIRST} 50`, `${SECOND} 50`, `${SECOND} 1`])
    expect(amounts(listed[1]!)).toEqual([`${FIRST} 50`, `${SECOND} 50`, `${FIRST} 1`, `${SECOND} 1`])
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

describe('同じ物', () => {
  const material = (id: string, name: string, section: Ingredient['section'] = 'pantry'): Ingredient => ({ id, name, section, updatedAt: '' })
  const materials = [material('soy', 'しょうゆ'), material('kanji', '醤油', 'other'), material('carrot', 'にんじん'), material('kana', 'ニンジン')]
  const groups = [{ names: ['しょうゆ', '醤油'] }]
  const hira = dish('hira', [['soy', num(2, '大さじ')]])
  const kanji = dish('kanji', [['kanji', num(1, '大さじ')]])
  const dishes = [hira, kanji]
  const both = [week(START, [['hira'], ['kanji']])]
  const base = { dishes, materials, groups }
  const checked = (name: string, amount: number) => mark({ [itemKey(name, '大さじ')]: { checked: amount } })

  it('書き方が違っても、代表の名前と売り場の1行になる', () => {
    const { listed } = build(both, base)
    expect(show(listed)).toEqual(['しょうゆ 大さじ3'])
    expect(listed[0]!.section).toBe('pantry')
    expect(list([week(START, [['kanji']])], base)).toEqual(['しょうゆ 大さじ1'])
    expect(list(both, { ...base, groups: [{ names: ['醤油', 'しょうゆ'] }] })).toEqual(['醤油 大さじ3'])
  })
  it('かなだけの違いは、組がなくても先に登録した名前の1行になる', () => {
    const carrots = [dish('a', [['kana', num(1, '本')]]), dish('b', [['carrot', num(2, '本')]])]
    expect(list([week(START, [['a'], ['b']])], { dishes: carrots, materials })).toEqual(['にんじん 3本'])
  })
  it('別の書き方の常備品が「ある」なら、家にある物になる', () => {
    const at = (state: StapleState) => build(both, { ...base, staples: [staple('醤油', state)] })
    expect([show(at('have').listed), show(at('have').home)]).toEqual([[], ['しょうゆ 大さじ3']])
    expect(show(at('low').listed)).toEqual(['しょうゆ 大さじ3'])
    const twins = [staple('醤油', 'have'), staple('しょうゆ', 'low')]
    expect(show(build(both, { ...base, staples: twins }).listed)).toEqual(['しょうゆ 大さじ3'])
  })
  it('片方だけチェックした後で組にしても外しても、チェックは変わらない', () => {
    const sources = { [FIRST]: checked('しょうゆ', 2) }
    expect(list(both, { ...base, sources })).toEqual(['しょうゆ 大さじ2✓', 'しょうゆ 大さじ1'])
    expect(list(both, { ...base, sources, groups: [] }).sort()).toEqual(['しょうゆ 大さじ2✓', '醤油 大さじ1'])
  })
  it('同じ物には、代表の目安が効く', () => {
    const potatoes = [material('p1', 'じゃがいも'), material('p2', 'じゃが芋')]
    const weights = [{ name: 'じゃが芋', unit: '個', grams: 100 }, { name: 'じゃがいも', unit: '個', grams: 150 }]
    const both = [dish('a', [['p1', num(1, '個')]]), dish('b', [['p2', num(300, 'g')]])]
    expect(
      list([week(START, [['a'], ['b']])], { dishes: both, materials: potatoes, weights, groups: [{ names: ['じゃがいも', 'じゃが芋'] }] }),
    ).toEqual(['じゃがいも 約3個（450g）'])
  })

  it('組にする前に片方だけ買って消し、その行を料理から外しても、買っていない分は残る', () => {
    const only = [week(START, [['hira']])]
    const sources = { [FIRST]: mark({ [itemKey('醤油', '大さじ')]: { bought: 1, done: { at: '1', seen: '', others: [] } } }) }
    expect(list(only, { ...base, sources })).toEqual(['しょうゆ 大さじ2'])
    const bottles = dish('hira', [['soy', num(2, '本')]])
    expect(list(only, { ...base, dishes: [bottles], sources })).toEqual(['しょうゆ 2本'])
  })
  it('両方の書き方が1つの料理にあれば、片方を買って消しても、もう片方は残る', () => {
    const mixed = dish('hira', [['soy', num(2, '大さじ')], ['kanji', num(1, '大さじ')]])
    const sources = { [FIRST]: mark({ [itemKey('醤油', '大さじ')]: { bought: 1, done: { at: '1', seen: '', others: [] } } }) }
    expect(list([week(START, [['hira']])], { ...base, dishes: [mixed], sources })).toEqual(['しょうゆ 大さじ2'])
  })
})

describe('同じ物の別の書き方に直した行', () => {
  const [T, S] = ['大さじ', '小さじ']
  const materials: Ingredient[] = ['しょうゆ', '醤油'].map((name) => ({ id: name, name, section: 'pantry', updatedAt: '' }))
  const groups = [{ names: ['しょうゆ', '醤油'] }]
  type Row = [name: string, quantity: Quantity, markName?: string]
  const recipe = (rows: Row[]): Dish => ({ ...dish('d', []), items: rows.map(([ingredientId, quantity, markName], i) => ({ id: `${i}`, ingredientId, quantity, markName })) })
  const done = (n: number, others: string[] = []): ItemMark => ({ bought: n, done: { at: '1', seen: '', others } })
  const after = (rows: Row[], items: Record<string, ItemMark>, more: Options = {}, home = {}) =>
    list([week(START, [['d']])], { dishes: [recipe(rows)], materials, groups, sources: { [FIRST]: mark(items, home) }, ...more })
  const K = itemKey

  it('前の名前で付けた印がそのまま効き、組を外しても残る', () => {
    const rows: Row[] = [['しょうゆ', num(1, T), '醤油']]
    expect(after(rows, { [K('醤油', T)]: { checked: 1 } })).toEqual(['しょうゆ 大さじ1✓'])
    expect(after(rows, { [K('醤油', T)]: { checked: 1 } }, { groups: [] })).toEqual(['しょうゆ 大さじ1✓'])
    expect(after(rows, {}, {}, { [homeKey('醤油')]: 'home' })).toEqual([])
    expect(after(rows, {})).toEqual(['しょうゆ 大さじ1'])
  })
  it('買って消した後に、量や単位を変えても戻らない', () => {
    const items = { [K('醤油', T)]: done(1) }
    expect(after([['しょうゆ', num(2, T), '醤油']], items)).toEqual([])
    expect(after([['しょうゆ', num(3, S), '醤油']], items)).toEqual([])
  })
  it('ほかの行がどちらの書き方でも、買った分だけが済みになる', () => {
    // しょうゆ 50ml は買っていない。書き方を、買った醤油のほうにそろえた
    expect(after([['醤油', num(1, T)], ['醤油', num(50, 'ml'), 'しょうゆ']], { [K('醤油', T)]: done(1, [K('しょうゆ', 'ml')]) })).toEqual(['しょうゆ 50ml'])
    // 買った醤油の書き方を、買っていないしょうゆにそろえた
    expect(after([['しょうゆ', num(1, T), '醤油'], ['しょうゆ', num(50, 'ml')]], { [K('醤油', T)]: done(1) })).toEqual(['しょうゆ 50ml'])
    expect(after([['しょうゆ', num(1, T), '醤油'], ['しょうゆ', num(2, T)]], { [K('醤油', T)]: { checked: 1 } })).toEqual(['しょうゆ 大さじ1✓', 'しょうゆ 大さじ2'])
  })
  it('同じ書き方の2行のうち、1行だけ直してもチェックが残る', () => {
    expect(after([['醤油', num(1, T)], ['しょうゆ', num(2, T), '醤油']], { [K('醤油', T)]: { checked: 3 } })).toEqual(['しょうゆ 大さじ3✓'])
    expect(after([['醤油', text('適量')], ['しょうゆ', text('適量'), '醤油']], { [K('醤油', null)]: { checked: 1 } })).toEqual(['しょうゆ 適量✓'])
  })
  it('組を外しても、買った物は戻らず、買っていない物は消えない', () => {
    const apart: Options = { groups: [] }
    // 2行とも買った後で、片方だけ直した
    const half: Row[] = [['醤油', num(1, T)], ['しょうゆ', num(50, 'ml'), '醤油']]
    const both = { [K('醤油', T)]: done(1, [K('醤油', 'ml')]), [K('醤油', 'ml')]: done(50, [K('醤油', T)]) }
    expect(after(half, both, apart)).toEqual([])
    const twins: Row[] = [['醤油', num(1, T)], ['しょうゆ', num(2, T), '醤油']]
    expect(after(twins, { [K('醤油', T)]: { checked: 3 } }, apart).sort()).toEqual(['しょうゆ 大さじ2✓', '醤油 大さじ1✓'].sort())
    // 2行の書き方を入れ替えた
    const swapped: Row[] = [['しょうゆ', num(1, T), '醤油'], ['醤油', num(50, 'ml'), 'しょうゆ']]
    expect(after(swapped, { [K('醤油', T)]: done(1, [K('しょうゆ', 'ml')]) }, apart)).toEqual(['醤油 50ml'])
  })
  it('1つの印を分け合う行も、組を外せば別の行に出て、押すと印の全部に効く', () => {
    const three = [...materials, { id: 'しょう油', name: 'しょう油', section: 'pantry' as const, updatedAt: '' }]
    const dishes = [recipe([['しょうゆ', num(1, T), '醤油'], ['しょう油', num(2, T), '醤油']])]
    const { listed } = build([week(START, [['d']])], { dishes, materials: three, groups: [] })
    expect(show(listed).sort()).toEqual(['しょうゆ 大さじ1', 'しょう油 大さじ2'].sort())
    expect(listed.flatMap((r) => r.parts.map((p) => p.need))).toEqual([3, 3])
  })
})
