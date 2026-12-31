import { disableNetwork, doc, enableNetwork, setDoc } from 'firebase/firestore'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseBackup, toBackupText } from '../domain/backup'
import { stapleRows } from '../domain/staples'
import { openRepository, type Repository } from './repository'
import { readList } from './testList'
import { createCloud, HUSBAND, memoryLastWeek, WIFE, type Cloud } from './testCloud'

let cloud: Cloud
let husband: Repository
let wife: Repository
let db: ReturnType<Cloud['connect']>
const TODAY = '2026-12-23'
const getToday = () => TODAY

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

const find = async (repo: Repository, name: string) =>
  (await repo.load()).staples.find((s) => s.name === name)
const names = async (repo: Repository) => (await repo.load()).staples.map((s) => s.name)
/** 買い物リストに出る常備品。買った物には✓を付ける */
async function rows(repo: Repository) {
  const { shopping, staples } = await repo.load()
  return stapleRows(staples, shopping.bought).map((r) => `${r.name}${r.checked ? '✓' : ''}`)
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
  it('圏外で選んだ見出しが相手に届き、相手が直した量も残る。「自動」に戻すと消える', async () => {
    const egg = (await find(husband, '卵'))!
    await disableNetwork(db)
    await husband.saveStaple({ ...egg, heading: 'dry' }, egg)
    await wife.saveStaple({ ...egg, amount: '1パック' }, egg)
    await enableNetwork(db)
    for (const repo of [husband, wife]) {
      await expect.poll(() => find(repo, '卵')).toMatchObject({ amount: '1パック', heading: 'dry' })
    }
    const chosen = (await find(wife, '卵'))!
    await wife.saveStaple({ ...chosen, heading: undefined }, chosen)
    await expect.poll(async () => 'heading' in (await find(husband, '卵'))!).toBe(false)
  })
  it('見出しは追加のときも選べて、書き出して読み込んでも残る。見出しのないファイルも読める', async () => {
    await husband.saveStaple({ name: 'はちみつ', amount: '', section: 'pantry', heading: 'sauce' })
    const { data } = parseBackup(toBackupText(await husband.exportAll()))
    const { id, ...item } = (await find(husband, 'はちみつ'))!
    await husband.removeStaple(id)
    await expect.poll(() => husband.status().unsent).toBe(false)
    await husband.replaceAll(data)
    await expect.poll(() => find(husband, 'はちみつ')).toEqual({ id, ...item })
    const old = data.staples!.map(({ heading: _heading, ...s }) => s)
    await husband.replaceAll(parseBackup(toBackupText({ ...data, staples: old })).data)
    await expect.poll(async () => (await husband.load()).staples).toEqual(old)
  })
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
  it('買うまで出て、買うと「ある」に戻り、線を引いて残る。削除すると消え、元に戻せる', async () => {
    const { id } = (await find(husband, 'コンソメ'))!
    await husband.setStapleState(id, 'low')
    expect(await rows(husband)).toEqual(['コンソメ'])
    await expect.poll(() => rows(wife)).toEqual(['コンソメ'])
    await wife.setStapleBought(id, true)
    await expect.poll(() => rows(husband)).toEqual(['コンソメ✓'])
    expect((await find(husband, 'コンソメ'))!.state).toBe('have')
    const undo = await husband.removeChecked({ parts: [], stapleIds: [id], extraIds: [] })
    expect(await rows(husband)).toEqual([])
    expect((await find(husband, 'コンソメ'))!.state).toBe('have')
    await undo()
    // 外すと、チェックする前の「少ない」に戻る
    await husband.setStapleBought(id, false)
    expect((await find(husband, 'コンソメ'))!.state).toBe('low')
    expect(await rows(husband)).toEqual(['コンソメ'])
  })
  it('買った後に登録を消した物は、チェックを外しても復活しない', async () => {
    const { id } = (await find(husband, 'コンソメ'))!
    await husband.setStapleState(id, 'out')
    await husband.setStapleBought(id, true)
    await husband.removeStaple(id)
    expect(await rows(husband)).toEqual(['コンソメ✓'])
    await husband.setStapleBought(id, false)
    expect(await rows(husband)).toEqual([])
    expect(await find(husband, 'コンソメ')).toBeUndefined()
  })
  it('「ある」常備品と同じ材料は自動で「家にある」に入り、「戻す」と「家にある」は後から押したほうが効く', async () => {
    await husband.saveDish({
      name: 'ゆで卵',
      items: [{ name: '卵', section: 'dairy', quantity: { kind: 'number', value: 2, unit: '個' } }],
    })
    const dish = (await husband.load()).dishes.find((d) => d.name === 'ゆで卵')!
    await husband.addMeal(TODAY, TODAY, dish.id)
    const read = () => readList(husband, TODAY)
    const { list, homeList, home } = await read()
    expect([list, homeList]).toEqual([[], ['卵 2個']])
    await husband.setAtHome(home[0]!.parts, false)
    expect((await read()).list).toEqual(['卵 2個'])
    await husband.setAtHome((await read()).listed[0]!.parts, true)
    expect((await read()).homeList).toEqual(['卵 2個'])
  })
  it('圏外で変えた物が、電波が戻ると相手に届く', async () => {
    const [consomme, egg] = [(await find(husband, 'コンソメ'))!, (await find(husband, '卵'))!]
    await husband.setStapleState(consomme.id, 'out')
    await expect.poll(() => rows(wife)).toEqual(['コンソメ'])
    await disableNetwork(db)
    await husband.setStapleBought(consomme.id, true)
    await husband.saveStaple({ name: 'ツナ缶', amount: '', section: 'pantry' })
    await husband.removeStaple(egg.id)
    expect(await rows(husband)).toEqual(['コンソメ✓'])
    expect(husband.status().unsent).toBe(true)
    expect(await rows(wife)).toEqual(['コンソメ'])
    await enableNetwork(db)
    await expect.poll(() => rows(wife)).toEqual(['コンソメ✓'])
    // 圏外の間の変更は、1つずつ順番に届く
    await expect
      .poll(() => names(wife))
      .toEqual(['冷凍ほうれん草', '乾燥わかめ', 'コンソメ', '鶏がらスープの素', 'ツナ缶'])
  })
})
