import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Dish } from '../domain/types'
import { materialsOfWeek } from '../domain/week'
import type { LastWeek } from './lastWeek'
import type { Repository } from './repository'
import { createCloud, HUSBAND, memoryLastWeek, WIFE, type Cloud } from './testCloud'

const START = '2026-12-27'
let cloud: Cloud
let lastWeek: LastWeek
let today: string
let repo: Repository
let curry: Dish
let soup: Dish

beforeEach(async () => {
  cloud = await createCloud()
  lastWeek = memoryLastWeek()
  today = '2026-12-23'
  repo = await cloud.open(() => today, HUSBAND, lastWeek)
  const { dishes } = await repo.load()
  curry = dishes.find((d) => d.name === 'カレーライス')!
  soup = dishes.find((d) => d.name === 'みそ汁')!
})
afterEach(async () => {
  repo.close()
  await cloud.close()
})

const weeks = async () => (await repo.load()).weeks
const firstWeek = async () => (await weeks())[0]!
const rename = (dish: Dish, name: string) =>
  repo.saveDish({ id: dish.id, name, items: [] })

describe('献立に料理を足す', () => {
  it('1日に複数、空の日もあってよく、開き直しても残る', async () => {
    await repo.addMeal(START, START, curry.id)
    await repo.addMeal(START, START, soup.id)
    await repo.addMeal(START, '2026-12-30', soup.id)
    repo.close()
    repo = await cloud.open(() => today, HUSBAND, lastWeek)
    expect(await weeks()).toHaveLength(1)
    expect((await firstWeek()).meals.map((m) => [m.date, m.dishId])).toEqual([
      [START, curry.id],
      [START, soup.id],
      ['2026-12-30', soup.id],
    ])
  })
  it('続けて押しても、週も料理も二重にならない', async () => {
    const ids = await Promise.all([
      repo.addMeal(START, START, curry.id),
      repo.addMeal(START, START, curry.id),
      repo.addMeal(START, START, soup.id),
    ])
    expect(new Set(ids).size).toBe(1)
    expect((await firstWeek()).meals).toHaveLength(2)
  })
  it('新しい料理を、保存と同時に献立か作り置き枠へ入れられる', async () => {
    const wife = await cloud.open(() => today, WIFE)
    const id = await repo.saveDish({ name: '新作', items: [] }, { startDate: START, date: START })
    expect(await repo.saveDish({ name: '新作の常備菜', items: [] }, { startDate: START })).toBe(id)
    const { dishes } = await repo.load()
    const idOf = (name: string) => dishes.find((d) => d.name === name)!.id
    const week = await firstWeek()
    expect(week.id).toBe(id)
    expect(week.meals).toMatchObject([{ date: START, dishId: idOf('新作') }])
    expect(week.batches).toMatchObject([{ dishId: idOf('新作の常備菜') }])
    await expect.poll(async () => (await wife.load()).weeks).toEqual([week])
    wife.close()
  })
  it('入力している間に相手が開始日を変えても、同じ週に入る', async () => {
    const wife = await cloud.open(() => today, WIFE)
    const weekId = await repo.addMeal(START, START, curry.id)
    await expect.poll(async () => (await wife.load()).weeks).toHaveLength(1)
    await wife.changeStartDate(weekId, '2026-12-28')
    const slot = { weekId, startDate: START }
    await repo.saveDish({ name: '新作', items: [] }, { ...slot, date: '2026-12-30' })
    await repo.saveDish({ name: '新作の常備菜', items: [] }, slot)
    await expect(
      repo.saveDish({ name: 'だめ', items: [] }, { ...slot, date: START }),
    ).rejects.toThrow('7日間')
    expect(await weeks()).toHaveLength(1)
    const week = await firstWeek()
    expect(week.meals.map((m) => m.date)).toEqual([START, '2026-12-30'])
    expect(week.batches).toHaveLength(1)
    wife.close()
  })
  it('献立に入れられないときは、料理も保存しない', async () => {
    const before = (await repo.load()).dishes
    const save = (startDate: string, date: string) =>
      repo.saveDish({ name: '新作', items: [] }, { startDate, date })
    await expect(save(START, '2027-01-03')).rejects.toThrow('7日間')
    await expect(save('2026-12-01', '2026-12-01')).rejects.toThrow('過ぎて')
    expect((await repo.load()).dishes).toEqual(before)
    expect(await weeks()).toEqual([])
  })
  it('その週の7日間に入らない日には足せない', async () => {
    await expect(repo.addMeal(START, '2026-12-26', curry.id)).rejects.toThrow('7日間')
    await expect(repo.addMeal(START, '2027-01-03', curry.id)).rejects.toThrow('7日間')
    expect(await weeks()).toEqual([])
  })
  it('外せる', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    await repo.removeMeal(id, (await firstWeek()).meals[0]!.id)
    expect((await firstWeek()).meals).toEqual([])
  })
})

describe('週ごとの保存と開始日', () => {
  it('週は別々に保存され、開始日順に並ぶ', async () => {
    await repo.addMeal('2027-01-03', '2027-01-03', soup.id)
    await repo.addMeal(START, START, curry.id)
    expect((await weeks()).map((w) => [w.startDate, w.meals.length])).toEqual([
      [START, 1],
      ['2027-01-03', 1],
    ])
  })
  it('開始日を変えても、料理は元の日付のまま残る', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    const before = (await firstWeek()).meals
    await repo.changeStartDate(id, '2026-12-28')
    expect(await firstWeek()).toMatchObject({ startDate: '2026-12-28', meals: before })
    await repo.changeStartDate(id, START)
    expect(await firstWeek()).toMatchObject({ startDate: START, meals: before })
  })
  it('重なる開始日は断り、何も変えない', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    await repo.addMeal('2027-01-03', '2027-01-03', soup.id)
    await expect(repo.changeStartDate(id, '2026-12-28')).rejects.toThrow('重なります')
    await expect(repo.addMeal('2026-12-24', '2026-12-24', soup.id)).rejects.toThrow('重なります')
    expect((await weeks()).map((w) => w.startDate)).toEqual([START, '2027-01-03'])
  })
})

describe('終わった週', () => {
  it('料理を編集・削除しても当時のまま。今の週には反映される', async () => {
    await repo.addMeal(START, START, curry.id)
    await repo.addMeal('2027-01-03', '2027-01-03', curry.id)
    today = '2027-01-03'

    await rename(curry, 'カレー改')
    let data = await repo.load()
    const nameIn = (i: number) =>
      materialsOfWeek(data.weeks[i]!, data, today).dishes.find((d) => d.id === curry.id)?.name
    expect([nameIn(0), nameIn(1)]).toEqual(['カレーライス', 'カレー改'])

    await repo.deleteDish(curry.id)
    data = await repo.load()
    expect(data.weeks.map((w) => w.meals.length)).toEqual([1, 0])
    expect([nameIn(0), nameIn(1)]).toEqual(['カレーライス', undefined])
    // 消えた材料も、当時の売り場ごと残っている
    expect(data.ingredients.some((i) => i.name === 'カレールウ')).toBe(false)
    expect(data.weeks[0]!.snapshot!.ingredients).toContainEqual(
      expect.objectContaining({ name: 'カレールウ', section: 'pantry' }),
    )
  })
  it('変更できない', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    const mealId = (await firstWeek()).meals[0]!.id
    today = '2027-01-03'
    await expect(repo.addMeal(START, START, soup.id)).rejects.toThrow('終わった週')
    await expect(repo.removeMeal(id, mealId)).rejects.toThrow('終わった週')
    await expect(repo.changeStartDate(id, '2027-01-03')).rejects.toThrow('終わった週')
  })
})

describe('最後に見ていた週', () => {
  it('開き直しても覚えていて、終わったら忘れる', async () => {
    await repo.addMeal('2026-12-20', '2026-12-26', curry.id)
    const next = await repo.addMeal(START, START, curry.id)
    expect((await repo.load()).lastWeekId).toBeUndefined()
    await repo.rememberWeek(next)
    repo.close()
    repo = await cloud.open(() => today, HUSBAND, lastWeek)
    expect((await repo.load()).lastWeekId).toBe(next)
    today = '2027-01-02'
    expect((await repo.load()).lastWeekId).toBe(next)
    today = '2027-01-03'
    expect((await repo.load()).lastWeekId).toBeUndefined()
  })
  it('終わった週を見返しても、覚えている週は変わらない', async () => {
    const past = await repo.addMeal('2026-12-20', '2026-12-20', curry.id)
    const next = await repo.addMeal(START, START, curry.id)
    today = START
    await repo.rememberWeek(next)
    await repo.rememberWeek(past)
    await repo.rememberWeek('存在しない週')
    expect((await repo.load()).lastWeekId).toBe(next)
  })
  it('売り場の順番の設定とは混ざらない', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    await repo.rememberWeek(id)
    await repo.moveSection('meat', -1)
    const data = await repo.load()
    expect(data.lastWeekId).toBe(id)
    expect(data.sectionOrder[0]).toBe('meat')
  })
})

describe('料理の削除', () => {
  it('範囲から外れて見えない日の分も含めて、献立から外す', async () => {
    const id = await repo.addMeal(START, START, curry.id)
    await repo.addMeal(START, '2026-12-29', soup.id)
    await repo.changeStartDate(id, '2026-12-28')
    await repo.deleteDish(curry.id)
    expect((await firstWeek()).meals.map((m) => m.dishId)).toEqual([soup.id])
  })
})
