import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseBackup, toBackupText } from '../domain/backup'
import { buildLines, formatLine } from '../domain/shopping'
import type { AllData } from '../domain/types'
import { addDays, materialsOfWeek } from '../domain/week'
import type { Repository } from './repository'
import { createCloud, WIFE, type Cloud } from './testCloud'

let today: string
let repo: Repository
let cloud: Cloud
const START = '2026-12-27'

beforeEach(async () => {
  today = '2026-12-23'
  cloud = await createCloud()
  repo = await cloud.open(() => today)
})
afterEach(async () => {
  repo.close()
  await cloud.close()
})

/** 終わった週、今の週、印、手で足した物、設定がそろったデータを作る */
async function fill() {
  const { dishes } = await repo.load()
  const [curry, nikujaga] = dishes
  await repo.addMeal('2026-12-20', '2026-12-20', curry!.id)
  const id = await repo.addMeal(START, START, nikujaga!.id)
  await repo.addExtra(START, { name: '洗剤', amount: '', section: 'household' })
  await repo.setAtHome(id, 'しょうゆ', true)
  for (const [name, unit, amount] of [['玉ねぎ', '個', 1], ['塩', null, null]] as const) {
    await repo.setChecked(
      id,
      {
        key: '',
        name,
        section: 'produce',
        measure: unit === null ? null : { unit, amount: amount! },
      },
      true,
    )
  }
  await repo.moveSection('fish', -1)
  await repo.rememberWeek(id)
  const [spinach, wakame] = (await repo.load()).staples
  await repo.setStapleState(spinach!.id, 'low')
  await repo.setStapleBought(START, spinach!.id, true)
  await repo.setStapleState(wakame!.id, 'out')
  await repo.setAtHome(id, '玉ねぎ', false)
  today = START
  await repo.deleteDish(curry!.id)
}

describe('書き出しと読み込み', () => {
  it('別の端末で読み込むと、同じ状態に戻る', async () => {
    await fill()
    const before = await repo.load()
    expect(before.weeks[0]!.snapshot).toBeDefined()
    const text = toBackupText(await repo.exportAll())

    const otherCloud = await createCloud()
    const other = await otherCloud.open(() => today)
    await other.replaceAll(parseBackup(text).data)
    expect(await other.load()).toEqual(before)
    expect(await other.exportAll()).toEqual(await repo.exportAll())
    other.close()
    await otherCloud.close()
  })
  it('読み込む前にあったデータは残らない', async () => {
    const empty: AllData = { dishes: [], ingredients: [], weeks: [], settings: [], staples: [] }
    await fill()
    await repo.replaceAll(parseBackup(toBackupText(empty)).data)
    expect(await repo.exportAll()).toEqual(empty)
  })
  it('途中で失敗したら、元のデータのまま', async () => {
    await fill()
    const before = await repo.exportAll()
    const broken = { ...before, weeks: [...before.weeks, { startDate: START }] } as AllData
    await expect(repo.replaceAll(broken)).rejects.toThrow()
    expect(await repo.exportAll()).toEqual(before)
  })
})

describe('2人で共有する前に書き出したファイル', () => {
  /** 共有に対応する前の版が書き出した形。印は配列で、週の文書の中に入っている */
  const old = {
    app: 'kondate',
    format: 2,
    exportedAt: '2026-12-24T00:00:00.000Z',
    data: {
      ingredients: [{ id: 'i', name: 'なす', section: 'produce', updatedAt: 't' }],
      dishes: [
        {
          id: 'd',
          name: '焼きなす',
          servings: 2,
          items: [{ id: 'x', ingredientId: 'i', quantity: { kind: 'number', value: 3, unit: '本' } }],
          createdAt: 't',
          updatedAt: 't',
        },
      ],
      weeks: [
        {
          id: 'w',
          startDate: START,
          meals: [{ id: 'm', date: START, dishId: 'd', servings: 2 }],
          batches: [{ id: 'b', dishId: 'd', eaten: false, updatedAt: 't' }],
          batchMeals: [{ id: 'bm', date: START, batchId: 'b' }],
          shopping: {
            checks: [{ name: 'なす', unit: '本', amount: 6 }],
            atHome: ['__塩.`/__'],
            extras: [
              { id: 'z', name: '洗剤', amount: '', section: 'household', checked: true, updatedAt: 't1' },
              { id: 'a', name: 'ラップ', amount: '2本', section: 'household', checked: false, updatedAt: 't2' },
            ],
          },
          createdAt: 't',
          updatedAt: 't',
        },
      ],
      settings: [
        { id: 'sectionOrder', order: ['meat', 'produce'], updatedAt: 't' },
        { id: 'lastWeek', weekId: 'w', updatedAt: 't' },
      ],
    },
  }

  it('印や手で足した物の並び順も含めて読み込め、相手にも同じ物が見える', async () => {
    const wife = await cloud.open(() => today, WIFE)
    await fill()
    const { staples } = await repo.exportAll()
    await repo.replaceAll(parseBackup(JSON.stringify(old)).data)
    // 常備品に対応する前のファイルなので、今の常備品は残る
    // 献立の人数は取り除かれ、今の週と先の週は登録した分量のままになる
    const weeks = old.data.weeks.map((week) => ({
      ...week,
      meals: week.meals.map(({ servings: _servings, ...meal }) => meal),
    }))
    await expect
      .poll(() => repo.exportAll())
      .toEqual({ ...old.data, weeks, staples })
    await expect
      .poll(async () => {
        const { dishes, ingredients, weeks } = await wife.exportAll()
        return { dishes, ingredients, weeks }
      })
      .toEqual({
        dishes: old.data.dishes,
        ingredients: old.data.ingredients,
        weeks,
      })
    wife.close()
  })
  it('人数を変えてあっても、終わった週の量は変わらず、今の週は登録した分量に戻る', async () => {
    const wife = await cloud.open(() => today, WIFE)
    const file = structuredClone(old)
    const [week] = file.data.weeks
    file.data.dishes[0]!.servings = 4
    week!.meals[0]!.servings = 6
    file.data.weeks.push({
      ...week!,
      id: 'past',
      startDate: '2026-12-13',
      meals: [{ id: 'pm', date: '2026-12-13', dishId: 'd', servings: 6 }],
      batches: [],
      batchMeals: [],
    })
    const amounts = async (r: Repository) => {
      const data = await r.load()
      return data.weeks.map((w) => {
        const { dishes, ingredients } = materialsOfWeek(w, data, today)
        return buildLines(w, dishes, ingredients).map(formatLine)
      })
    }
    // 前の週は 3本 × 6/4。今の週は、日付の分と作り置きの分で 3本 + 3本
    const expected = [['4.5本'], ['6本']]
    await repo.replaceAll(parseBackup(JSON.stringify(file)).data)
    expect(await amounts(repo)).toEqual(expected)
    await expect
      .poll(async () => (await wife.exportAll()).weeks.map((w) => w.meals[0]!.servings))
      .toEqual([6, undefined])
    await expect.poll(() => amounts(wife)).toEqual(expected)
    // 当時の内容を書き残してあるので、後で料理を変えても、前の週は変わらない
    await wife.saveDish({ id: 'd', name: '焼きなす', items: [] })
    expect(await amounts(wife)).toEqual([['4.5本'], []])
    wife.close()
  })
  it('5年分を超える週があっても、読み込みと置き換えができる', async () => {
    const [week] = old.data.weeks
    const many = (prefix: string): AllData =>
      ({
        ...old.data,
        settings: [],
        weeks: Array.from({ length: 300 }, (_, i) => ({
          ...week,
          id: `${prefix}${i}`,
          startDate: addDays(START, i * 7),
          batches: [],
          batchMeals: [],
        })),
      }) as AllData
    await repo.replaceAll(many('a'))
    await repo.replaceAll(many('b'))
    const { weeks } = await repo.load()
    expect(weeks).toHaveLength(300)
    expect(weeks.every((w) => w.id.startsWith('b'))).toBe(true)
  }, 20_000)
})

describe('おかしなファイルは断る', () => {
  it.each(['', '{', '[]', 'null', '{"app":"other"}'])('「%s」は別のファイル', (text) => {
    expect(() => parseBackup(text)).toThrow('このアプリで書き出したファイルではありません')
  })
  it('新しい版のファイルは、その旨を伝える', () => {
    expect(() => parseBackup('{"app":"kondate","format":5}')).toThrow('新しい版')
  })

  const damages: [string, (data: any) => void][] = [
    ['料理の一覧がない', (d) => delete d.dishes],
    ['料理のIDが重複', (d) => d.dishes.push(d.dishes[0])],
    ['人数が0', (d) => (d.dishes[0].servings = 0)],
    ['数量が文字', (d) => (d.dishes[0].items[0].quantity = { kind: 'number', value: '1', unit: '' })],
    ['材料が足りない', (d) => d.ingredients.pop()],
    ['知らない売り場', (d) => (d.ingredients[0].section = 'x')],
    ['同じ名前の材料', (d) => (d.ingredients[1].name = d.ingredients[0].name)],
    ['ありえない日付', (d) => (d.weeks[0].startDate = '2026-02-31')],
    ['献立の料理がない', (d) => (d.weeks[1].meals[0].dishId = 'x')],
    ['当時の記録が欠けている', (d) => delete d.weeks[0].snapshot.ingredients],
    ['チェックの量がおかしい', (d) => (d.weeks[1].shopping.checks.find((c: any) => c.unit).amount = null)],
    ['手で足した物の名前がない', (d) => (d.weeks[1].shopping.extras[0].name = '')],
    ['常備品がない', (d) => delete d.staples],
    ['常備品の状態がおかしい', (d) => (d.staples[0].state = 'x')],
    ['常備品のIDが重複', (d) => d.staples.push(d.staples[0])],
    ['買った常備品の戻す状態がおかしい', (d) => (d.weeks[1].shopping.bought[0].from = 'have')],
    ['知らない設定', (d) => (d.settings[0].id = 'x')],
  ]
  it.each(damages)('%s', async (_name, damage) => {
    await fill()
    const file = JSON.parse(toBackupText(await repo.exportAll()))
    file.data.weeks.sort((a: { startDate: string }, b: { startDate: string }) =>
      a.startDate < b.startDate ? -1 : 1,
    )
    expect(() => parseBackup(JSON.stringify(file))).not.toThrow()
    damage(file.data)
    expect(() => parseBackup(JSON.stringify(file))).toThrow('壊れている')
  })
})
