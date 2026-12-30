import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DishDraft, SectionId } from '../domain/types'
import { localToday } from '../domain/week'
import type { LastWeek } from './lastWeek'
import type { Repository } from './repository'
import { SEED_DISHES, SEED_SECTIONS } from './seed'
import { createCloud, HUSBAND, memoryLastWeek, type Cloud } from './testCloud'

let cloud: Cloud
let lastWeek: LastWeek
let repo: Repository

beforeEach(async () => {
  cloud = await createCloud()
  lastWeek = memoryLastWeek()
  repo = await cloud.open(localToday, HUSBAND, lastWeek)
})
afterEach(async () => {
  repo.close()
  await cloud.close()
})

/** アプリを閉じて開き直す */
async function reopen() {
  repo.close()
  repo = await cloud.open(localToday, HUSBAND, lastWeek)
}

const draft = (name: string, items: [string, SectionId][], id?: string): DishDraft => ({
  id,
  name,
  items: items.map(([itemName, section]) => ({
    name: itemName,
    section,
    quantity: { kind: 'number', value: 1, unit: '個' },
  })),
})

const findDish = async (name: string) => (await repo.load()).dishes.find((d) => d.name === name)
const findIngredient = async (name: string) =>
  (await repo.load()).ingredients.filter((i) => i.name === name)

describe('定番の料理', () => {
  it('15品が、決めた順に入っている', async () => {
    const { dishes, ingredients } = await repo.load()
    expect(dishes).toHaveLength(15)
    expect(dishes.map((d) => d.name)).toEqual(SEED_DISHES.map((d) => d.name))
    const ids = new Set(ingredients.map((i) => i.id))
    expect(dishes.every((d) => d.items.every((i) => ids.has(i.ingredientId)))).toBe(true)
  })
  it('相手が前の版のアプリでも計算できるように、料理の人数の値は残っている', async () => {
    await repo.saveDish(draft('なす炒め', []))
    const { dishes } = await repo.load()
    expect(dishes.every((d) => d.servings === 2)).toBe(true)
  })
  it('使われていない材料が混ざっていない', () => {
    const used = new Set(SEED_DISHES.flatMap((d) => d.items.map((i) => i[0])))
    expect(Object.keys(SEED_SECTIONS).filter((n) => !used.has(n))).toEqual([])
  })
  it('削除すると、開き直しても復活しない', async () => {
    const curry = await findDish('カレーライス')
    await repo.deleteDish(curry!.id)
    await reopen()
    expect(await findDish('カレーライス')).toBeUndefined()
    expect((await repo.load()).dishes).toHaveLength(14)
  })
  it('全部消しても、開き直して復活しない', async () => {
    for (const d of (await repo.load()).dishes) await repo.deleteDish(d.id)
    await reopen()
    expect(await repo.load()).toMatchObject({ dishes: [], ingredients: [], weeks: [] })
  })
})

describe('追加と編集', () => {
  it('追加した料理は、開き直しても残り、最後に並ぶ', async () => {
    await repo.saveDish(draft('なす炒め', [['なす', 'produce']]))
    await reopen()
    const { dishes } = await repo.load()
    expect(dishes).toHaveLength(16)
    expect(dishes.at(-1)).toMatchObject({ name: 'なす炒め' })
  })
  it('編集しても、IDと並び順は変わらず、件数も増えない', async () => {
    const before = await findDish('肉じゃが')
    await repo.saveDish(draft('肉じゃが改', [['牛こま肉', 'meat']], before!.id))
    await reopen()
    const { dishes } = await repo.load()
    expect(dishes).toHaveLength(15)
    expect(dishes[1]).toMatchObject({ id: before!.id, name: '肉じゃが改' })
    expect(dishes[1]!.items).toHaveLength(1)
  })
})

describe('料理の区分', () => {
  it('付けて保存でき、区分を渡さない保存では今のまま残る', async () => {
    await repo.saveDish({ ...draft('豚汁', []), kind: 'soup' })
    const { id } = (await findDish('豚汁'))!
    await repo.saveDish(draft('豚汁改', [], id))
    await reopen()
    expect(await findDish('豚汁改')).toMatchObject({ kind: 'soup' })
    await repo.saveDish({ ...draft('豚汁改', [], id), kind: 'main' })
    expect(await findDish('豚汁改')).toMatchObject({ kind: 'main' })
  })
})

describe('元のリンクとメモ', () => {
  it('付けて保存でき、渡さない保存では残り、空にすると消える', async () => {
    const url = 'https://example.com/a'
    await repo.saveDish({ ...draft('豚汁', []), url, memo: '弱火で\n10分' })
    const { id } = (await findDish('豚汁'))!
    await repo.saveDish(draft('豚汁改', [], id))
    await reopen()
    expect(await findDish('豚汁改')).toMatchObject({ url, memo: '弱火で\n10分' })
    await repo.saveDish({ ...draft('豚汁改', [], id), url: '', memo: '' })
    const saved = await findDish('豚汁改')
    expect(saved).not.toHaveProperty('url')
    expect(saved).not.toHaveProperty('memo')
  })
})

describe('材料と売り場の共有', () => {
  it('同じ名前の材料は1つだけで、売り場の変更がほかの料理にも効く', async () => {
    const [before] = await findIngredient('豆腐')
    await repo.saveDish(draft('湯豆腐', [['　豆腐 ', 'other']]))
    const after = await findIngredient('豆腐')
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({ id: before!.id, section: 'other' })
    const mapo = await findDish('麻婆豆腐')
    expect(mapo!.items.some((i) => i.ingredientId === before!.id)).toBe(true)
  })
  it('1つの料理に同じ新しい材料が2行あっても、材料は1つ', async () => {
    await repo.saveDish(draft('なす三昧', [['なす', 'produce'], ['なす', 'produce']]))
    expect(await findIngredient('なす')).toHaveLength(1)
  })
  it('どの料理も使わなくなった材料だけが消える', async () => {
    const curry = await findDish('カレーライス')
    await repo.deleteDish(curry!.id)
    expect(await findIngredient('カレールウ')).toHaveLength(0)
    expect(await findIngredient('玉ねぎ')).toHaveLength(1)
  })
})
