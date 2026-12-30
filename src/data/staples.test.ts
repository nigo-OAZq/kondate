import { disableNetwork, doc, enableNetwork, setDoc } from 'firebase/firestore'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { stapleRows } from '../domain/staples'
import { shoppingOf } from '../domain/shopping'
import { openRepository, type Repository } from './repository'
import { createCloud, HUSBAND, memoryLastWeek, WIFE, type Cloud } from './testCloud'

const START = '2026-12-27'
const NEXT = '2027-01-03'
let cloud: Cloud
let husband: Repository
let wife: Repository
let db: ReturnType<Cloud['connect']>
let today = '2026-12-23'
const getToday = () => today

beforeEach(async () => {
  today = '2026-12-23'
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

const find = async (repo: Repository, name: string) =>
  (await repo.load()).staples.find((s) => s.name === name)
const names = async (repo: Repository) => (await repo.load()).staples.map((s) => s.name)
/** その週の買い物リストに出る常備品。買った物には✓を付ける */
async function rows(repo: Repository, startDate: string) {
  const { weeks, staples } = await repo.load()
  const { bought } = shoppingOf(weeks.find((w) => w.startDate === startDate))
  return stapleRows(staples, bought, false).map((r) => `${r.name}${r.checked ? '✓' : ''}`)
}

describe('常備品の登録', () => {
  it('同時に初めて開いても、最初の5つは二重にならず、全部「ある」', async () => {
    const { staples } = await husband.load()
    expect(staples.map((s) => s.name)).toEqual([
      '冷凍ほうれん草',
      '乾燥わかめ',
      '卵',
      'コンソメ',
      '鶏がらスープの素',
    ])
    expect(staples.every((s) => s.state === 'have')).toBe(true)
    await expect.poll(async () => (await wife.load()).staples).toEqual(staples)
  })
  it('全部消した後に開き直しても、復活しない', async () => {
    for (const { id } of (await husband.load()).staples) await husband.removeStaple(id)
    await expect.poll(() => names(wife)).toEqual([])
    const again = await cloud.open(getToday)
    expect(await names(again)).toEqual([])
    again.close()
  })
  it('前の版から使っているデータにも、最初の5つが入る', async () => {
    const old = await createCloud()
    const device = old.connect(HUSBAND)
    await setDoc(doc(device, 'shared', 'catalog'), { dishes: [], ingredients: [], weeks: [] })
    const repo = await openRepository(device, { getToday, lastWeek: memoryLastWeek() })
    await expect.poll(async () => (await names(repo)).length).toBe(5)
    repo.close()
    await old.close()
  })
  it('追加と編集が相手に届き、名前がそろう。編集しても状態は変わらない', async () => {
    await husband.saveStaple({ name: ' ﾎﾟﾝ酢 ', amount: ' 1本 ', section: 'pantry' })
    const added = (await find(husband, 'ポン酢'))!
    expect(added).toMatchObject({ amount: '1本', state: 'have' })
    await husband.setStapleState(added.id, 'low')
    await husband.saveStaple({ name: 'ポン酢', amount: '2本', section: 'other' }, added)
    await expect
      .poll(() => find(wife, 'ポン酢'))
      .toMatchObject({ amount: '2本', section: 'other', state: 'low' })
    expect((await names(husband)).at(-1)).toBe('ポン酢')
  })
  it('同じ名前は2つ登録できない。自分自身は同じ名前のまま編集できる', async () => {
    const egg = (await find(husband, '卵'))!
    await expect(
      husband.saveStaple({ name: '卵 ', amount: '', section: 'other' }),
    ).rejects.toThrow('もう登録されています')
    await husband.saveStaple({ name: '卵', amount: '1パック', section: 'dairy' }, egg)
    expect((await find(husband, '卵'))!.amount).toBe('1パック')
  })
  it('消した物は、相手が状態を変えても編集しても復活しない', async () => {
    const egg = (await find(wife, '卵'))!
    await husband.removeStaple(egg.id)
    await wife.setStapleState(egg.id, 'out')
    await expect.poll(() => find(wife, '卵')).toBeUndefined()
    await expect(wife.saveStaple({ ...egg, name: '玉子' }, egg)).rejects.toThrow('削除しました')
    expect(await find(husband, '卵')).toBeUndefined()
  })
})

describe('圏外や同時の編集', () => {
  it('圏外で編集した物を相手が消していたら、復活しない', async () => {
    const egg = (await find(husband, '卵'))!
    await disableNetwork(db)
    await husband.saveStaple({ ...egg, name: '玉子', amount: '1パック' }, egg)
    await wife.removeStaple(egg.id)
    await enableNetwork(db)
    await expect.poll(() => husband.status().unsent).toBe(false)
    for (const repo of [husband, wife]) await expect.poll(async () => (await names(repo)).length).toBe(4)
  })
  it('別々の項目を直したら、両方残る', async () => {
    const egg = (await find(husband, '卵'))!
    await wife.saveStaple({ ...egg, amount: '1パック' }, egg)
    await expect.poll(async () => (await find(husband, '卵'))!.amount).toBe('1パック')
    await husband.saveStaple({ ...egg, section: 'other' }, egg)
    expect(await find(husband, '卵')).toMatchObject({ amount: '1パック', section: 'other' })
  })
  it('圏外で同じ名前が2つできても、量は直せる', async () => {
    const tuna = { name: 'ツナ缶', amount: '', section: 'pantry' as const }
    await disableNetwork(db)
    await husband.saveStaple(tuna)
    await wife.saveStaple(tuna)
    await enableNetwork(db)
    await expect.poll(async () => (await names(husband)).length).toBe(7)
    const [first] = (await husband.load()).staples.filter((s) => s.name === 'ツナ缶')
    await husband.saveStaple({ ...tuna, amount: '3缶' }, first)
    expect((await husband.load()).staples.find((s) => s.id === first!.id)!.amount).toBe('3缶')
  })
})

describe('買い物リストとのつながり', () => {
  it('買うまでどの週にも出て、買うと「ある」に戻り、その週にだけ線を引いて残る', async () => {
    const { id } = (await find(husband, 'コンソメ'))!
    await husband.setStapleState(id, 'low')
    for (const week of [START, NEXT]) expect(await rows(husband, week)).toEqual(['コンソメ'])
    await expect.poll(() => rows(wife, START)).toEqual(['コンソメ'])
    const weekId = await wife.setStapleBought(START, id, true)
    expect((await wife.load()).weeks.map((w) => w.id)).toEqual([weekId])
    await expect.poll(() => rows(husband, START)).toEqual(['コンソメ✓'])
    expect(await rows(husband, NEXT)).toEqual([])
    expect((await find(husband, 'コンソメ'))!.state).toBe('have')
    // 外すと、チェックする前の「少ない」に戻る
    await husband.setStapleBought(START, id, false)
    expect((await find(husband, 'コンソメ'))!.state).toBe('low')
    expect(await rows(husband, START)).toEqual(['コンソメ'])
  })
  it('買った後に登録を消した物は、チェックを外しても復活しない', async () => {
    const { id } = (await find(husband, 'コンソメ'))!
    await husband.setStapleState(id, 'out')
    await husband.setStapleBought(START, id, true)
    await husband.removeStaple(id)
    expect(await rows(husband, START)).toEqual(['コンソメ✓'])
    await husband.setStapleBought(START, id, false)
    expect(await rows(husband, START)).toEqual([])
    expect(await find(husband, 'コンソメ')).toBeUndefined()
  })
  it('終わった週では変えられない', async () => {
    const { id } = (await find(husband, 'コンソメ'))!
    await husband.setStapleState(id, 'out')
    await husband.setStapleBought(START, id, true)
    today = NEXT
    await expect(husband.setStapleBought(START, id, false)).rejects.toThrow('終わった週')
    expect((await find(husband, 'コンソメ'))!.state).toBe('have')
  })
  it('「戻す」と「家にある」は、後から押したほうが効く', async () => {
    const weekId = await husband.addExtra(START, { name: '洗剤', amount: '', section: 'other' })
    const shopping = async () => shoppingOf((await husband.load()).weeks[0])
    await husband.setAtHome(weekId, '卵', false)
    expect(await shopping()).toMatchObject({ atHome: [], needed: ['卵'] })
    await husband.setAtHome(weekId, '卵', true)
    expect((await shopping()).atHome).toEqual(['卵'])
    expect((await shopping()).needed).toBeUndefined()
  })
  it('圏外で変えた物が、電波が戻ると相手に届く', async () => {
    const [consomme, egg] = [(await find(husband, 'コンソメ'))!, (await find(husband, '卵'))!]
    await husband.addExtra(START, { name: '洗剤', amount: '', section: 'other' })
    await husband.setStapleState(consomme.id, 'out')
    await expect.poll(() => rows(wife, START)).toEqual(['コンソメ'])
    await disableNetwork(db)
    await husband.setStapleBought(START, consomme.id, true)
    await husband.saveStaple({ name: 'ツナ缶', amount: '', section: 'pantry' })
    await husband.removeStaple(egg.id)
    expect(await rows(husband, START)).toEqual(['コンソメ✓'])
    expect(husband.status().unsent).toBe(true)
    expect(await rows(wife, START)).toEqual(['コンソメ'])
    await enableNetwork(db)
    await expect.poll(() => rows(wife, START)).toEqual(['コンソメ✓'])
    // 圏外の間の変更は、1つずつ順番に届く
    await expect
      .poll(() => names(wife))
      .toEqual(['冷凍ほうれん草', '乾燥わかめ', 'コンソメ', '鶏がらスープの素', 'ツナ缶'])
  })
})
