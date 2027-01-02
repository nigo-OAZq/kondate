import { disableNetwork, enableNetwork } from 'firebase/firestore'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseBackup, toBackupText } from '../domain/backup'
import { openRepository, type Repository } from './repository'
import { createCloud, HUSBAND, memoryLastWeek, WIFE, type Cloud } from './testCloud'
import { readList } from './testList'

const TODAY = '2026-12-23'
const getToday = () => TODAY
const TACO = { name: 'タコミートシーズニング', note: '半分' }

let cloud: Cloud
let husband: Repository
let wife: Repository
let db: ReturnType<Cloud['connect']>

beforeEach(async () => {
  cloud = await createCloud()
  db = cloud.connect(HUSBAND)
  ;[husband, wife] = await Promise.all([
    openRepository(db, { getToday, lastWeek: memoryLastWeek() }),
    cloud.open(getToday, WIFE),
  ])
})
afterEach(async () => {
  husband.close()
  wife.close()
  await cloud.close()
})

const remnants = async (repo: Repository) => (await repo.load()).remnants
const shown = async (repo: Repository) => (await remnants(repo)).map((r) => `${r.name} ${r.note}`)

describe('使いかけの登録', () => {
  it('初めは空で、追加と編集が相手に届き、名前がそろう。開き直しても残る', async () => {
    expect(await remnants(husband)).toEqual([])
    await husband.saveRemnant({ name: ' ﾎﾟﾝ酢 ', note: ' 少し ' })
    await husband.saveRemnant(TACO)
    await expect.poll(() => shown(wife)).toEqual(['ポン酢 少し', 'タコミートシーズニング 半分'])
    const [ponzu] = await remnants(wife)
    await wife.saveRemnant({ name: 'ポン酢', note: '' }, ponzu)
    await expect.poll(() => shown(husband)).toEqual(['ポン酢 ', 'タコミートシーズニング 半分'])
    const again = await cloud.open(getToday)
    expect(await remnants(again)).toEqual(await remnants(wife))
    again.close()
  })
  it('使い切ると消え、元に戻すと同じ所に戻る', async () => {
    await husband.saveRemnant(TACO)
    await husband.saveRemnant({ name: '春巻きの皮', note: '3枚' })
    const before = await remnants(husband)
    const undo = await husband.useUpRemnant(before[0]!.id)
    expect(await shown(husband)).toEqual(['春巻きの皮 3枚'])
    await expect.poll(() => shown(wife)).toEqual(['春巻きの皮 3枚'])
    await undo()
    expect(await remnants(husband)).toEqual(before)
    await expect.poll(() => remnants(wife)).toEqual(before)
  })
  it('同じ物は2つ登録できない。名前を変えなければ、ひとことは直せる', async () => {
    await husband.saveRemnant({ name: 'しょうゆ', note: '半分' })
    await expect(husband.saveRemnant({ name: '醤油', note: '' })).rejects.toThrow('同じ物の「しょうゆ」')
    await expect(husband.saveRemnant({ name: 'しょうゆ', note: '' })).rejects.toThrow('もう使いかけにあります')
    const [soy] = await remnants(husband)
    await husband.saveRemnant({ name: 'しょうゆ', note: '少し' }, soy)
    expect(await shown(husband)).toEqual(['しょうゆ 少し'])
  })
})

describe('圏外や同時の変更', () => {
  it('圏外で追加と「使い切った」をすると、電波が戻ったときに届く', async () => {
    await husband.saveRemnant(TACO)
    await expect.poll(() => shown(wife)).toHaveLength(1)
    await disableNetwork(db)
    await husband.useUpRemnant((await remnants(husband))[0]!.id)
    await husband.saveRemnant({ name: '春巻きの皮', note: '' })
    expect(await shown(husband)).toEqual(['春巻きの皮 '])
    expect(husband.status().unsent).toBe(true)
    await enableNetwork(db)
    await expect.poll(() => shown(wife)).toEqual(['春巻きの皮 '])
  })
  it('使い切った物は、相手が圏外で編集しても復活しない', async () => {
    await husband.saveRemnant(TACO)
    await expect.poll(() => shown(wife)).toHaveLength(1)
    const [taco] = await remnants(husband)
    await disableNetwork(db)
    await husband.saveRemnant({ ...TACO, note: '少し' }, taco)
    await wife.useUpRemnant(taco!.id)
    await enableNetwork(db)
    await expect.poll(() => husband.status().unsent).toBe(false)
    for (const repo of [husband, wife]) await expect.poll(() => shown(repo)).toEqual([])
    await expect(wife.saveRemnant({ ...TACO, note: '少し' }, taco)).rejects.toThrow('使い切った')
    // もうない物を使い切って戻しても、何も出てこない
    await (await wife.useUpRemnant(taco!.id))()
    expect(await shown(wife)).toEqual([])
  })
  it('別々の項目を直したら両方残る。圏外で2つできた物は両方残り、ひとことを直せる', async () => {
    await husband.saveRemnant(TACO)
    await expect.poll(() => shown(wife)).toHaveLength(1)
    const [taco] = await remnants(husband)
    await disableNetwork(db)
    await husband.saveRemnant({ ...TACO, name: 'タコスの素' }, taco)
    await husband.saveRemnant({ name: '酢', note: '' })
    await wife.saveRemnant({ ...TACO, note: '少し' }, taco)
    await wife.saveRemnant({ name: '酢', note: '1本' })
    await enableNetwork(db)
    await expect.poll(async () => (await shown(husband)).sort()).toEqual(['タコスの素 少し', '酢 ', '酢 1本'])
    const empty = (await remnants(husband)).find((r) => r.name === '酢' && r.note === '')
    await husband.saveRemnant({ name: '酢', note: '半分' }, empty)
    expect(await shown(husband)).toContain('酢 半分')
  })
})

describe('買い物リストと書き出し', () => {
  it('登録しても、買い物リストの行と分量と「家にある物」は変わらない', async () => {
    await husband.saveDish({
      name: 'タコス',
      items: [
        { name: TACO.name, section: 'pantry', quantity: { kind: 'number', value: 1, unit: '袋' } },
        { name: '卵', section: 'dairy', quantity: { kind: 'number', value: 1, unit: '個' } },
      ],
    })
    const dish = (await husband.load()).dishes.find((d) => d.name === 'タコス')!
    await husband.addMeal(TODAY, TODAY, dish.id)
    for (const name of [TACO.name, '卵', '春巻きの皮']) await husband.saveRemnant({ name, note: '半分' })
    const { list, homeList } = await readList(husband, TODAY)
    expect(list).toEqual(['タコミートシーズニング 1袋'])
    expect(homeList).toEqual(['卵 1個'])
  })
  it('書き出して読み込むと同じ状態に戻る。前の版のファイルなら、今の使いかけが残る', async () => {
    await husband.saveRemnant(TACO)
    await husband.saveRemnant({ name: '春巻きの皮', note: '' })
    const before = await remnants(husband)
    const file = JSON.parse(toBackupText(await husband.exportAll()))
    await husband.useUpRemnant(before[0]!.id)
    await expect.poll(() => husband.status().unsent).toBe(false)
    await husband.replaceAll(parseBackup(JSON.stringify(file)).data)
    await expect.poll(() => remnants(husband)).toEqual(before)
    delete file.data.remnants
    await husband.replaceAll(parseBackup(JSON.stringify({ ...file, format: 9 })).data)
    await expect.poll(() => remnants(wife)).toEqual(before)
  })
})
