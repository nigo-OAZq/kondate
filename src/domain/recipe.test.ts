import { describe, expect, it } from 'vitest'
import { parseForm } from './dishForm'
import { describeServings, parseReadRecipe, toRows, type ReadRecipe } from './recipe'
import { namesOf } from './sameNames'

const item = (patch: Partial<ReadRecipe['items'][number]> = {}) => ({
  name: '玉ねぎ',
  amount: 2,
  unit: '個',
  words: '',
  section: 'produce' as const,
  ...patch,
})
const rows = (servings: number | null, items: ReadRecipe['items'], known = [] as [string, 'tofu'][]) =>
  toRows(
    { name: '', kind: null, servings, items },
    namesOf([], known.map(([name, section]) => ({ id: name, name, section, updatedAt: '' }))),
  ).map((r) => [r.name, r.amount, r.unit, r.section])

describe('読み取った返事を調べる', () => {
  const parse = (data: unknown) => parseReadRecipe(JSON.stringify(data))

  it('空白と全角・半角をそろえ、長すぎる文字は登録画面の長さに切る', () => {
    expect(
      parse({
        name: ' 肉　じゃが ',
        kind: 'main',
        servings: 4,
        items: [{ name: 'ﾊﾑ\n', amount: 1, unit: ' 枚', words: '', section: 'meat' }],
      }),
    ).toEqual({ name: '肉 じゃが', kind: 'main', servings: 4, items: [item({ name: 'ハム', amount: 1, unit: '枚', section: 'meat' })] })
    expect(parse({ name: 'あ'.repeat(99), items: [item()] })!.name).toHaveLength(50)
  })
  it('おかしな値は、書いていないものとして扱う', () => {
    expect(
      parse({
        name: 5,
        kind: '主菜',
        servings: 0,
        items: [null, { name: '' }, { name: '塩', amount: -1, unit: 3, section: '知らない' }],
      }),
    ).toEqual({
      name: '',
      kind: null,
      servings: null,
      items: [item({ name: '塩', amount: null, unit: '', section: 'other' })],
    })
  })
  it.each(['', '{', 'null', '{"items":{}}', '{"items":[]}', '{"items":[{"name":" "}]}'])(
    '材料がなければ、読み取れなかったことにする: %s',
    (text) => expect(parseReadRecipe(text)).toBeUndefined(),
  )
})

describe('登録画面に入れる', () => {
  it('4人分は半分、1人分は倍、3人分は小数第2位まで', () => {
    expect(rows(4, [item()])).toEqual([['玉ねぎ', '1', '個', 'produce']])
    expect(rows(1, [item({ amount: 1.5 })])[0]![1]).toBe('3')
    expect(rows(3, [item({ amount: 1 })])[0]![1]).toBe('0.67')
    expect(rows(99, [item({ amount: 0.1 })])[0]![1]).toBe('0.01')
  })
  it('2人分か、何人分か分からなければ、そのまま', () => {
    expect(rows(2, [item()])[0]![1]).toBe('2')
    expect(rows(null, [item()])[0]![1]).toBe('2')
  })
  it('言葉の量はそのまま。書いていないか、数字の混ざった量は「適量」', () => {
    const words = ['少々', '', '2〜3個'].map((w) => item({ amount: null, unit: '個', words: w }))
    expect(rows(4, words).map((r) => r.slice(1, 3))).toEqual([
      ['少々', ''],
      ['適量', ''],
      ['適量', ''],
    ])
  })
  it('登録済みの材料は、その売り場に合わせる。同じ材料は同じ売り場にそろえる', () => {
    const items = [
      item({ name: '豆腐', section: 'other' }),
      item({ name: 'ごま', section: 'pantry' }),
      item({ name: 'ごま', section: 'other' }),
    ]
    expect(rows(2, items, [['豆腐', 'tofu']]).map((r) => r[3])).toEqual(['tofu', 'pantry', 'pantry'])
  })
  it('入れたままの形で保存できる', () => {
    const items = [item(), item({ name: '塩', amount: null, words: '少々', section: 'pantry' })]
    const values = { name: '新作', kind: 'main' as const, url: '', memo: '', rows: toRows({ name: '', kind: null, servings: 4, items }, namesOf([], [])) }
    expect(parseForm(values).draft!.items.map((i) => i.quantity)).toEqual([
      { kind: 'number', value: 1, unit: '個' },
      { kind: 'text', text: '少々' },
    ])
  })
  it('同じ材料が2回出てきたら、両方とも入れる', () => {
    const items = [
      item({ name: '強力粉', amount: 3, unit: '大さじ', section: 'pantry' }),
      item({ name: '強力粉', amount: 150, unit: 'g', section: 'pantry' }),
    ]
    expect(rows(null, items).map((r) => r.slice(0, 3))).toEqual([
      ['強力粉', '3', '大さじ'],
      ['強力粉', '150', 'g'],
    ])
  })
  it('どう計算したかを伝える', () => {
    expect(describeServings(4)).toContain('4人分のレシピを、2人分に')
    expect(describeServings(2)).toContain('分量のまま')
    expect(describeServings(null)).toContain('書いていなかった')
  })
})
