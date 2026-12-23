import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildLines, checkState, shoppingOf } from '../domain/shopping'
import type { Dish, Week } from '../domain/types'
import { materialsOfWeek } from '../domain/week'
import { openRepository, type Repository } from './repository'

const START = '2026-12-27'
const NEXT = '2027-01-03'
let dbName: string
let today: string
let repo: Repository
let curry: Dish
let nikujaga: Dish

beforeEach(async () => {
  dbName = crypto.randomUUID()
  today = '2026-12-23'
  repo = await openRepository(dbName, () => today)
  const { dishes } = await repo.load()
  curry = dishes.find((d) => d.name === 'カレーライス')!
  nikujaga = dishes.find((d) => d.name === '肉じゃが')!
})
afterEach(() => repo.close())

async function view(index = 0) {
  const data = await repo.load()
  const week = data.weeks[index]!
  const { dishes, ingredients } = materialsOfWeek(week, data, today)
  return { week, shopping: shoppingOf(week), lines: buildLines(week, dishes, ingredients) }
}
/** 材料名の行のチェックを切り替える */
async function check(name: string, checked = true) {
  const { week, lines } = await view()
  await repo.setChecked(week.id, lines.find((l) => l.name === name)!, checked)
}
async function isChecked(name: string) {
  const { shopping, lines } = await view()
  return checkState(lines.find((l) => l.name === name)!, shopping.checks).checked
}

describe('リストの作り直し', () => {
  it('献立を変えても、手で足した物、「家にある」、チェックが残る。量が増えた物だけ外れる', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    await repo.addExtra(START, { name: '洗剤', amount: '1本', section: 'household' })
    await check('玉ねぎ')
    await check('カレールウ')
    await repo.setAtHome(id, 'じゃがいも', true)

    await repo.addMeal(START, '2026-12-28', nikujaga.id)
    expect(await isChecked('玉ねぎ')).toBe(false)
    expect(await isChecked('カレールウ')).toBe(true)
    const { shopping } = await view()
    expect(shopping.atHome).toEqual(['じゃがいも'])
    expect(shopping.extras).toMatchObject([
      { name: '洗剤', amount: '1本', section: 'household', checked: false },
    ])
  })
  it('減ってから元に戻っても、料理を外してまた選んでも、チェックは残る', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    const mealId = async () => (await view()).week.meals[0]!.id
    await check('玉ねぎ')
    await repo.changeServings(id, await mealId(), -1)
    expect(await isChecked('玉ねぎ')).toBe(true)
    await repo.changeServings(id, await mealId(), 1)
    expect(await isChecked('玉ねぎ')).toBe(true)
    await repo.removeMeal(id, await mealId())
    await repo.addMeal(START, START, curry.id)
    expect(await isChecked('玉ねぎ')).toBe(true)
  })
  it('増えて外れた後にチェックし直すと、新しい量で残る', async () => {
    await repo.addMeal(START, START, curry.id)
    await check('玉ねぎ')
    await repo.addMeal(START, '2026-12-28', nikujaga.id)
    await check('玉ねぎ')
    expect(await isChecked('玉ねぎ')).toBe(true)
    expect((await view()).shopping.checks.filter((c) => c.name === '玉ねぎ')).toHaveLength(1)
    await check('玉ねぎ', false)
    expect(await isChecked('玉ねぎ')).toBe(false)
  })
  it('開始日を変えても残る', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    await repo.addExtra(START, { name: '洗剤', amount: '', section: 'household' })
    await check('玉ねぎ')
    await repo.setAtHome(id, 'にんじん', true)
    const before = (await view()).shopping
    await repo.changeStartDate(id, '2026-12-26')
    expect((await view()).shopping).toEqual(before)
  })
})

describe('「家にある」と、手で足した物', () => {
  it('「家にある」は元に戻せ、二重に入らない', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    await repo.setAtHome(id, '玉ねぎ', true)
    await repo.setAtHome(id, '玉ねぎ', true)
    expect((await view()).shopping.atHome).toEqual(['玉ねぎ'])
    await repo.setAtHome(id, '玉ねぎ', false)
    expect((await view()).shopping.atHome).toEqual([])
  })
  it('料理を選んでいない週にも足せて、チェックと削除ができ、開き直しても残る', async () => {
    const id = await repo.addExtra(START, { name: ' ラップ ', amount: '', section: 'household' })
    await repo.addExtra(START, { name: '洗剤', amount: '2本', section: 'household' })
    const [wrap] = (await view()).shopping.extras
    await repo.setExtraChecked(id, wrap!.id, true)
    repo.close()
    repo = await openRepository(dbName, () => today)
    expect((await view()).shopping.extras).toMatchObject([
      { name: 'ラップ', checked: true },
      { name: '洗剤', checked: false },
    ])
    await repo.removeExtra(id, wrap!.id)
    expect((await view()).shopping.extras).toMatchObject([{ name: '洗剤' }])
  })
  it('新しい週には引き継がない', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    await repo.addExtra(START, { name: '洗剤', amount: '', section: 'household' })
    await check('玉ねぎ')
    await repo.setAtHome(id, 'にんじん', true)
    await repo.addMeal(NEXT, NEXT, curry.id)
    expect((await view(1)).shopping).toEqual({ checks: [], atHome: [], extras: [] })
  })
})

describe('終わった週', () => {
  it('変更できず、料理や売り場を変えても当時のまま', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    await repo.addExtra(START, { name: '洗剤', amount: '', section: 'household' })
    const before = await view()
    today = NEXT
    const [line] = before.lines
    const extraId = before.shopping.extras[0]!.id
    for (const attempt of [
      () => repo.setChecked(id, line!, true),
      () => repo.setAtHome(id, '玉ねぎ', true),
      () => repo.addExtra(START, { name: 'x', amount: '', section: 'other' }),
      () => repo.setExtraChecked(id, extraId, true),
      () => repo.removeExtra(id, extraId),
    ]) {
      await expect(attempt()).rejects.toThrow('終わった週')
    }
    await repo.saveDish({
      id: curry.id,
      name: 'カレー改',
      servings: 2,
      items: [{ name: '玉ねぎ', section: 'other', quantity: { kind: 'text', text: '適量' } }],
    })
    expect((await view()).lines).toEqual(before.lines)
  })
})

describe('売り場の順番', () => {
  it('変えた順番が残り、続けて押した分も効く', async () => {
    await Promise.all([repo.moveSection('fish', -1), repo.moveSection('fish', -1)])
    repo.close()
    repo = await openRepository(dbName, () => today)
    expect((await repo.load()).sectionOrder.slice(0, 3)).toEqual(['fish', 'produce', 'meat'])
  })
})

it('機能2の版で作った週は、更新しても残り、空のリストで始まる', async () => {
  const name = crypto.randomUUID()
  const week: Week = {
    id: 'w',
    startDate: START,
    meals: [{ id: 'm', date: START, dishId: curry.id, servings: 2 }],
    createdAt: '',
    updatedAt: '',
  }
  const old = await openDB(name, 2, {
    upgrade(db) {
      db.createObjectStore('dishes', { keyPath: 'id' }).put(curry)
      db.createObjectStore('ingredients', { keyPath: 'id' })
      db.createObjectStore('weeks', { keyPath: 'id' }).put(week)
    },
  })
  old.close()
  const upgraded = await openRepository(name, () => today)
  await upgraded.setAtHome('w', '玉ねぎ', true)
  const data = await upgraded.load()
  upgraded.close()
  expect(data.dishes).toHaveLength(1)
  expect(data.weeks).toMatchObject([{ meals: week.meals, shopping: { atHome: ['玉ねぎ'] } }])
})
