import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseBackup, toBackupText } from '../domain/backup'
import { buildLines, checkState, formatLine } from '../domain/shopping'
import type { Dish } from '../domain/types'
import { allBatches, isPlanned, leftoversAt, materialsOfWeek } from '../domain/week'
import type { LastWeek } from './lastWeek'
import type { Repository } from './repository'
import { createCloud, HUSBAND, memoryLastWeek, type Cloud } from './testCloud'

const FIRST = '2026-12-27'
const SECOND = '2027-01-03'
const THIRD = '2027-01-10'
let cloud: Cloud
let lastWeek: LastWeek
let today: string
let repo: Repository
let salad: Dish

const saveSalad = (name: string, potatoes: number, id?: string) =>
  repo.saveDish({
    id,
    name,
    servings: 4,
    items: [
      {
        name: 'テスト芋',
        section: 'produce',
        quantity: { kind: 'number', value: potatoes, unit: '個' },
      },
      { name: 'テスト塩', section: 'pantry', quantity: { kind: 'text', text: '少々' } },
    ],
  })

beforeEach(async () => {
  cloud = await createCloud()
  lastWeek = memoryLastWeek()
  today = '2026-12-23'
  repo = await cloud.open(() => today, HUSBAND, lastWeek)
  await saveSalad('ポテサラ', 3)
  salad = (await repo.load()).dishes.find((d) => d.name === 'ポテサラ')!
})
afterEach(async () => {
  repo.close()
  await cloud.close()
})

const weekAt = async (startDate: string) =>
  (await repo.load()).weeks.find((w) => w.startDate === startDate)!
const batchAt = async (startDate: string) => (await weekAt(startDate)).batches![0]!
/** その週の買い物リスト */
async function linesAt(startDate: string) {
  const data = await repo.load()
  const week = data.weeks.find((w) => w.startDate === startDate)!
  const { dishes, ingredients } = materialsOfWeek(week, data, today)
  return buildLines(week, dishes, ingredients)
}
const list = async (startDate: string) =>
  (await linesAt(startDate)).map((l) => `${l.name} ${formatLine(l)}`)
async function leftovers(startDate: string) {
  const data = await repo.load()
  return leftoversAt(startDate, allBatches(data.weeks, data, today)).map((l) => `${l.weekStart} ${l.name}`)
}

describe('作り置き枠', () => {
  it('新しい週にも入れられ、続けて押しても1つだけで、開き直しても残る', async () => {
    const ids = await Promise.all([repo.addBatch(FIRST, salad.id), repo.addBatch(FIRST, salad.id)])
    expect(new Set(ids).size).toBe(1)
    repo.close()
    repo = await cloud.open(() => today, HUSBAND, lastWeek)
    expect((await weekAt(FIRST)).batches).toMatchObject([{ dishId: salad.id, eaten: false }])
  })
  it('外せて、買い物リストからも消える', async () => {
    const id = await repo.addBatch(FIRST, salad.id)
    await repo.removeBatch(id, (await batchAt(FIRST)).id)
    expect((await weekAt(FIRST)).batches).toEqual([])
    expect(await list(FIRST)).toEqual([])
  })
  it('終わった週では、足すのも外すのもできない', async () => {
    const id = await repo.addBatch(FIRST, salad.id)
    const batchId = (await batchAt(FIRST)).id
    today = SECOND
    await expect(repo.addBatch(FIRST, salad.id)).rejects.toThrow('終わった週')
    await expect(repo.removeBatch(id, batchId)).rejects.toThrow('終わった週')
  })
  it('削除した料理は入れられない', async () => {
    await repo.deleteDish(salad.id)
    await expect(repo.addBatch(FIRST, salad.id)).rejects.toThrow('削除されています')
  })
})

describe('買い物リスト', () => {
  it('登録した分量のまま、入れた週にだけ1回入る', async () => {
    await repo.addBatch(FIRST, salad.id)
    await repo.addExtra(SECOND, { name: '洗剤', amount: '', section: 'household' })
    expect(await list(FIRST)).toEqual(['テスト芋 3個', 'テスト塩 適量'])
    expect(await list(SECOND)).toEqual([])
  })
  it('同じ料理が日付のある献立にもあれば合算し、増えたらチェックが外れる', async () => {
    const id = await repo.addMeal(FIRST, FIRST, salad.id) // 2人分なので1.5個
    const before = (await linesAt(FIRST)).find((l) => l.name === 'テスト芋')!
    await repo.setChecked(id, before, true)
    await repo.addBatch(FIRST, salad.id)
    expect(await list(FIRST)).toEqual(['テスト芋 4.5個', 'テスト塩 適量'])
    const after = (await linesAt(FIRST)).find((l) => l.name === 'テスト芋')!
    const { checks } = (await weekAt(FIRST)).shopping!
    expect(checkState(after, checks)).toEqual({ checked: false, increasedFrom: '1.5個' })
  })
  it('食べきっても、開始日を変えても、その週のリストは変わらない', async () => {
    const id = await repo.addBatch(FIRST, salad.id)
    const before = await list(FIRST)
    await repo.setEaten(id, (await batchAt(FIRST)).id, true)
    expect(await list(FIRST)).toEqual(before)
    await repo.changeStartDate(id, '2026-12-28')
    expect(await list('2026-12-28')).toEqual(before)
  })
})

describe('残ってる作り置き', () => {
  it('食べきるまで、後のすべての週に出る。作った週と前の週には出ない', async () => {
    const id = await repo.addBatch(FIRST, salad.id)
    expect(await leftovers('2026-12-20')).toEqual([])
    expect(await leftovers(FIRST)).toEqual([])
    expect(await leftovers(SECOND)).toEqual([`${FIRST} ポテサラ`])
    expect(await leftovers(THIRD)).toEqual([`${FIRST} ポテサラ`])

    today = THIRD
    const batchId = (await batchAt(FIRST)).id
    await repo.setEaten(id, batchId, true)
    expect(await leftovers(SECOND)).toEqual([])
    expect(await leftovers(THIRD)).toEqual([])
    expect((await batchAt(FIRST)).eaten).toBe(true)

    await repo.setEaten(id, batchId, false)
    expect(await leftovers(THIRD)).toEqual([`${FIRST} ポテサラ`])
  })
  it('同じ料理を別の週にも作ったら、別々に出て、別々に食べきれる', async () => {
    const id = await repo.addBatch(FIRST, salad.id)
    await repo.addBatch(SECOND, salad.id)
    expect(await leftovers(THIRD)).toEqual([`${FIRST} ポテサラ`, `${SECOND} ポテサラ`])
    await repo.setEaten(id, (await batchAt(FIRST)).id, true)
    expect(await leftovers(THIRD)).toEqual([`${SECOND} ポテサラ`])
  })
  it('ない作り置きは食べきれない', async () => {
    const id = await repo.addBatch(FIRST, salad.id)
    await expect(repo.setEaten(id, 'x', true)).rejects.toThrow('見つかりません')
    await expect(repo.setEaten('x', 'x', true)).rejects.toThrow('見つかりません')
  })
})

describe('作り置きを日付の献立に入れる', () => {
  const daysAt = async (startDate: string) =>
    ((await weekAt(startDate)).batchMeals ?? []).map((m) => m.date)

  it('同じ週でも次の週でも、何日に入れても材料は増えない。普通に選ぶと増える', async () => {
    await repo.addBatch(FIRST, salad.id)
    const { id } = await batchAt(FIRST)
    await Promise.all([repo.addBatchMeal(FIRST, FIRST, id), repo.addBatchMeal(FIRST, FIRST, id)])
    await repo.addBatchMeal(FIRST, '2026-12-28', id)
    await repo.addBatchMeal(SECOND, SECOND, id)
    expect(await daysAt(FIRST)).toEqual([FIRST, '2026-12-28'])
    expect(await daysAt(SECOND)).toEqual([SECOND])
    expect(await list(FIRST)).toEqual(['テスト芋 3個', 'テスト塩 適量'])
    expect(await list(SECOND)).toEqual([])
    await repo.addMeal(SECOND, SECOND, salad.id)
    expect(await list(SECOND)).toEqual(['テスト芋 1.5個', 'テスト塩 適量'])
  })
  it('食べきっても日付には残り、新しくは入れられない。日付からだけ外せる', async () => {
    const weekId = await repo.addBatch(FIRST, salad.id)
    const { id } = await batchAt(FIRST)
    await repo.addBatchMeal(FIRST, FIRST, id)
    await repo.setEaten(weekId, id, true)
    expect(await daysAt(FIRST)).toEqual([FIRST])
    await expect(repo.addBatchMeal(FIRST, '2026-12-28', id)).rejects.toThrow('食べきって')
    await repo.removeBatchMeal(weekId, (await weekAt(FIRST)).batchMeals![0]!.id)
    expect(await daysAt(FIRST)).toEqual([])
    expect((await weekAt(FIRST)).batches).toHaveLength(1)
  })
  it.each(['枠から外す', '料理を削除する'])('%sと、後の週の日付からも外れる', async (how) => {
    const weekId = await repo.addBatch(FIRST, salad.id)
    const { id } = await batchAt(FIRST)
    await repo.addBatchMeal(FIRST, FIRST, id)
    await repo.addBatchMeal(SECOND, SECOND, id)
    if (how === '枠から外す') await repo.removeBatch(weekId, id)
    else await repo.deleteDish(salad.id)
    expect([await daysAt(FIRST), await daysAt(SECOND)]).toEqual([[], []])
  })
  it('終わった週に作った残りは、料理を削除しても日付に残る', async () => {
    await repo.addBatch(FIRST, salad.id)
    await repo.addBatchMeal(SECOND, SECOND, (await batchAt(FIRST)).id)
    today = SECOND
    await repo.deleteDish(salad.id)
    expect(await daysAt(SECOND)).toEqual([SECOND])
    const data = await repo.load()
    expect(allBatches(data.weeks, data, today)[0]!.name).toBe('ポテサラ')
  })
  it('作る前の週、7日間の外、終わった週には入れられない', async () => {
    await repo.addBatch(SECOND, salad.id)
    const { id } = await batchAt(SECOND)
    await expect(repo.addBatchMeal(FIRST, FIRST, id)).rejects.toThrow('見つかりません')
    await expect(repo.addBatchMeal(SECOND, FIRST, id)).rejects.toThrow('7日間')
    today = THIRD
    await expect(repo.addBatchMeal(SECOND, SECOND, id)).rejects.toThrow('終わった週')
  })
  it('食べる週が作る週より前になる開始日には、どちらの週からも変えられない', async () => {
    const making = await repo.addBatch(FIRST, salad.id)
    const eating = await repo.addBatchMeal(SECOND, SECOND, (await batchAt(FIRST)).id)
    await expect(repo.changeStartDate(making, THIRD)).rejects.toThrow('作る週より前')
    await expect(repo.changeStartDate(eating, '2026-12-20')).rejects.toThrow('作る週より前')
    await repo.changeStartDate(eating, THIRD)
    await repo.removeBatchMeal(eating, (await weekAt(THIRD)).batchMeals![0]!.id)
    await repo.changeStartDate(eating, '2026-12-20')
    expect(await weekAt('2026-12-20')).toBeDefined()
  })
  it('書き出して読み込むと元に戻り、作り置きのない日付は断る', async () => {
    await repo.addBatch(FIRST, salad.id)
    await repo.addBatchMeal(SECOND, SECOND, (await batchAt(FIRST)).id)
    const before = await repo.exportAll()
    const text = toBackupText(before)
    expect(parseBackup(text).data).toEqual(before)
    const file = JSON.parse(text)
    for (const w of file.data.weeks) delete w.batches
    expect(() => parseBackup(JSON.stringify(file))).toThrow('壊れている')
  })
})

describe('料理の編集と削除', () => {
  it('終わった週に作った分は当時のまま。今の週の枠からは外れる', async () => {
    const id = await repo.addBatch(FIRST, salad.id)
    await repo.addBatch(SECOND, salad.id)
    today = SECOND
    await saveSalad('ポテサラ改', 5, salad.id)
    expect(await leftovers(THIRD)).toEqual([`${FIRST} ポテサラ`, `${SECOND} ポテサラ改`])
    expect(await list(FIRST)).toContain('テスト芋 3個')
    expect(await list(SECOND)).toContain('テスト芋 5個')

    await repo.deleteDish(salad.id)
    expect((await weekAt(SECOND)).batches).toEqual([])
    expect(await leftovers(THIRD)).toEqual([`${FIRST} ポテサラ`])
    expect(await list(FIRST)).toContain('テスト芋 3個')
    await repo.setEaten(id, (await batchAt(FIRST)).id, true)
    expect(await leftovers(THIRD)).toEqual([])
  })
  it('作り置きだけで使っていても、使用中とみなす', async () => {
    await repo.addBatch(FIRST, salad.id)
    const { weeks } = await repo.load()
    expect(isPlanned(salad.id, weeks, today)).toBe(true)
    expect(isPlanned(salad.id, weeks, SECOND)).toBe(false)
  })
})

describe('書き出しと読み込み', () => {
  it('食べきった印や、削除した料理の残りも含めて元に戻る', async () => {
    const id = await repo.addBatch(FIRST, salad.id)
    const other = (await repo.load()).dishes[0]!
    await repo.addBatch(FIRST, other.id)
    await repo.setEaten(id, (await batchAt(FIRST)).id, true)
    today = SECOND
    await repo.deleteDish(other.id)
    const before = await repo.exportAll()
    const { data } = parseBackup(toBackupText(before))
    await repo.replaceAll({ dishes: [], ingredients: [], weeks: [], settings: [] })
    await repo.replaceAll(data)
    expect(await repo.exportAll()).toEqual(before)
    expect(await leftovers(SECOND)).toEqual([`${FIRST} ${other.name}`])
  })
  it('作り置きに対応する前のファイルも読み込め、続けて作り置きを入れられる', async () => {
    await repo.addMeal(FIRST, FIRST, salad.id)
    const file = JSON.parse(toBackupText(await repo.exportAll()))
    file.format = 1
    expect(file.data.weeks[0].batches).toBeUndefined()
    await repo.replaceAll(parseBackup(JSON.stringify(file)).data)
    await repo.addBatch(FIRST, salad.id)
    expect((await weekAt(FIRST)).batches).toHaveLength(1)
  })
  it.each([
    ['料理がない', { dishId: 'x' }],
    ['印がおかしい', { eaten: 'はい' }],
    ['IDがない', { id: '' }],
  ])('作り置きの%sファイルは断る', async (_name, damage) => {
    await repo.addBatch(FIRST, salad.id)
    const file = JSON.parse(toBackupText(await repo.exportAll()))
    Object.assign(file.data.weeks[0].batches[0], damage)
    expect(() => parseBackup(JSON.stringify(file))).toThrow('壊れている')
  })
})
