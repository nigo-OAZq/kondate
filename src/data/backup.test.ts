import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseBackup, toBackupText } from '../domain/backup'
import { SEED_WEIGHTS } from './seed'
import { EMPTY_SHOPPING } from '../domain/shopping'
import type { AllData } from '../domain/types'
import { addDays } from '../domain/week'
import type { Repository } from './repository'
import { readList } from './testList'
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
  await repo.addExtra({ name: '洗剤', amount: '', section: 'household' })
  const row = async (name: string) =>
    (await readList(repo, today)).listed.find((r) => r.name === name)!
  await repo.setAtHome((await row('しょうゆ')).parts, true)
  for (const name of ['玉ねぎ', 'じゃがいも']) await repo.setChecked((await row(name)).parts, true)
  await repo.removeChecked({ parts: (await row('玉ねぎ')).parts, stapleIds: [], extraIds: [] })
  await repo.moveSection('fish', -1)
  await repo.saveWeight({ name: 'かぶ', unit: '個', grams: 90 })
  await repo.rememberWeek(id)
  const [spinach, wakame] = (await repo.load()).staples
  await repo.setStapleState(spinach!.id, 'low')
  await repo.setStapleBought(spinach!.id, true)
  await repo.setStapleState(wakame!.id, 'out')
  await repo.saveRemnant({ name: 'タコミートシーズニング', note: '半分' })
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
    const empty: AllData = { dishes: [], ingredients: [], weeks: [], settings: [], staples: [], shopping: EMPTY_SHOPPING, weights: [], same: { groups: [], answered: [] }, remnants: [] }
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

  it('買い物リストは空になり、相手にも同じ物が見える', async () => {
    const wife = await cloud.open(() => today, WIFE)
    await fill()
    // 目安に対応する前のファイルなので、今の目安も残る
    const { staples, weights, same, remnants } = await repo.exportAll()
    expect(remnants).toHaveLength(1)
    await repo.replaceAll(parseBackup(JSON.stringify(old)).data)
    // 常備品と使いかけに対応する前のファイルなので、今の物は残る
    // 献立の人数は取り除かれ、今の週と先の週は登録した分量のままになる
    const weeks = old.data.weeks.map(({ shopping: _shopping, ...week }) => ({
      ...week,
      meals: week.meals.map(({ servings: _servings, ...meal }) => meal),
    }))
    await expect
      .poll(() => repo.exportAll())
      .toEqual({ ...old.data, weeks, staples, shopping: EMPTY_SHOPPING, weights, same, remnants })
    await expect
      .poll(async () => {
        const { dishes, ingredients, weeks, shopping } = await wife.exportAll()
        return { dishes, ingredients, weeks, shopping }
      })
      .toEqual({
        dishes: old.data.dishes,
        ingredients: old.data.ingredients,
        weeks,
        shopping: EMPTY_SHOPPING,
      })
    wife.close()
  })
  it('人数を変えてあっても、終わった週はそのまま、今の週は登録した分量に戻る', async () => {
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
    await repo.replaceAll(parseBackup(JSON.stringify(file)).data)
    // 今の週の、日付の分と作り置きの分で 3本 + 3本
    expect((await readList(repo, today)).list).toEqual(['なす 6本'])
    await expect
      .poll(async () => (await wife.exportAll()).weeks.map((w) => w.meals[0]!.servings))
      .toEqual([6, undefined])
    expect((await readList(wife, today)).list).toEqual(['なす 6本'])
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

describe('目安の重さに対応する前のファイル', () => {
  it('読み込め、目安は最初の値のまま。買い物リストも元に戻る', async () => {
    await fill()
    await repo.removeWeight('かぶ')
    const before = await repo.exportAll()
    const file = JSON.parse(toBackupText(before))
    file.format = 5
    delete file.data.weights
    await repo.replaceAll(parseBackup(JSON.stringify(file)).data)
    expect(await repo.exportAll()).toEqual({ ...before, weights: SEED_WEIGHTS })
  })
})

describe('「同じ物」に対応する前のファイル', () => {
  it('読み込め、今の組と答えはそのまま残る。新しいファイルでは元に戻る', async () => {
    await repo.saveGroup(['テスト芋', 'テストいも'])
    await repo.answerQuestion('酒/料理酒', false)
    const before = await repo.exportAll()
    const group = { names: ['テスト芋', 'テストいも'] }
    await repo.removeGroup(group)
    await repo.replaceAll(parseBackup(toBackupText(before)).data)
    expect(await repo.exportAll()).toEqual(before)

    const file = JSON.parse(toBackupText(before))
    file.format = 7
    delete file.data.same
    await repo.replaceAll(parseBackup(JSON.stringify(file)).data)
    expect(await repo.exportAll()).toEqual(before)
  })
})

describe('料理の区分に対応する前のファイル', () => {
  it('読み込め、区分はないまま。新しいファイルでは区分も元に戻る', async () => {
    await repo.saveDish({ name: '豚汁', kind: 'soup', url: 'https://example.com/a', memo: 'メモ', items: [] })
    const before = await repo.exportAll()
    await repo.replaceAll(parseBackup(toBackupText(before)).data)
    expect(await repo.exportAll()).toEqual(before)
    expect(before.dishes.find((d) => d.name === '豚汁')).toMatchObject({ kind: 'soup', url: 'https://example.com/a', memo: 'メモ' })

    const file = JSON.parse(toBackupText(before))
    file.format = 6
    for (const d of file.data.dishes) delete d.kind
    await repo.replaceAll(parseBackup(JSON.stringify(file)).data)
    expect((await repo.load()).dishes.every((d) => d.kind === undefined)).toBe(true)
  })
})

describe('おかしなファイルは断る', () => {
  it.each(['', '{', '[]', 'null', '{"app":"other"}'])('「%s」は別のファイル', (text) => {
    expect(() => parseBackup(text)).toThrow('このアプリで書き出したファイルではありません')
  })
  it('新しい版のファイルは、その旨を伝える', () => {
    expect(() => parseBackup('{"app":"kondate","format":11}')).toThrow('新しい版')
  })

  const firstSource = (d: any) => Object.values<any>(d.shopping.sources)[0]
  const firstMark = (d: any) => Object.values<any>(firstSource(d).items)[0]
  const damages: [string, (data: any) => void][] = [
    ['同じ名前が2つの組にある', (d) => d.same.groups.push({ names: ['ショウユ', '別の名前'] })],
    ['料理の一覧がない', (d) => delete d.dishes],
    ['料理のIDが重複', (d) => d.dishes.push(d.dishes[0])],
    ['人数が0', (d) => (d.dishes[0].servings = 0)],
    ['候補の料理がない', (d) => (d.weeks[1].candidates = [{ id: 'c', dishId: 'x' }])],
    ['候補と献立のIDが重複', (d) => (d.weeks[1].candidates = [{ ...d.weeks[1].meals[0] }])],
    ['開いてはいけないリンク', (d) => (d.dishes[0].url = 'javascript:alert(1)')],
    ['メモが文字でない', (d) => (d.dishes[0].memo = {})],
    ['知らない区分', (d) => (d.dishes[0].kind = 'x')],
    ['数量が文字', (d) => (d.dishes[0].items[0].quantity = { kind: 'number', value: '1', unit: '' })],
    ['材料が足りない', (d) => d.ingredients.pop()],
    ['知らない売り場', (d) => (d.ingredients[0].section = 'x')],
    ['同じ名前の材料', (d) => (d.ingredients[1].name = d.ingredients[0].name)],
    ['ありえない日付', (d) => (d.weeks[0].startDate = '2026-02-31')],
    ['献立の料理がない', (d) => (d.weeks[1].meals[0].dishId = 'x')],
    ['当時の記録が欠けている', (d) => delete d.weeks[0].snapshot.ingredients],
    ['買い物リストがない', (d) => delete d.shopping],
    ['チェックの量がおかしい', (d) => (firstMark(d).checked = 'x')],
    ['印を付けた材料がおかしい', (d) => (firstSource(d).items.x = {})],
    ['家にある印がおかしい', (d) => (firstSource(d).home = { hしょうゆ: true })],
    ['手で足した物の名前がない', (d) => (d.shopping.extras[0].name = '')],
    ['常備品がない', (d) => delete d.staples],
    ['常備品の状態がおかしい', (d) => (d.staples[0].state = 'x')],
    ['使いかけがない', (d) => delete d.remnants],
    ['使いかけの名前が空', (d) => (d.remnants[0].name = '')],
    ['使いかけのIDが重複', (d) => d.remnants.push(d.remnants[0])],
    ['常備品のIDが重複', (d) => d.staples.push(d.staples[0])],
    ['買った常備品の戻す状態がおかしい', (d) => (d.shopping.bought[0].from = 'have')],
    ['目安がない', (d) => delete d.weights],
    ['目安の重さが0', (d) => (d.weights[0].grams = 0)],
    ['目安の材料が重複', (d) => d.weights.push(d.weights[0])],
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
