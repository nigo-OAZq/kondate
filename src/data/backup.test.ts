import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseBackup, toBackupText } from '../domain/backup'
import type { AllData } from '../domain/types'
import type { Repository } from './repository'
import { createCloud, type Cloud } from './testCloud'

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
    const empty: AllData = { dishes: [], ingredients: [], weeks: [], settings: [] }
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

describe('おかしなファイルは断る', () => {
  it.each(['', '{', '[]', 'null', '{"app":"other"}'])('「%s」は別のファイル', (text) => {
    expect(() => parseBackup(text)).toThrow('このアプリで書き出したファイルではありません')
  })
  it('新しい版のファイルは、その旨を伝える', () => {
    expect(() => parseBackup('{"app":"kondate","format":3}')).toThrow('新しい版')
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
