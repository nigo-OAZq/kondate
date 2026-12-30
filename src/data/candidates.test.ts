import { arrayRemove, doc, getDoc, updateDoc } from 'firebase/firestore'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseBackup, toBackupText } from '../domain/backup'
import { groupCandidates, isPlanned } from '../domain/week'
import type { Repository } from './repository'
import { readList } from './testList'
import { createCloud, HUSBAND, WIFE, type Cloud } from './testCloud'

const FIRST = '2026-12-27'
const MONDAY = '2026-12-28'
const TUESDAY = '2026-12-29'
const SECOND = '2027-01-03'
let cloud: Cloud
let today: string
let repo: Repository
let soup: string
let main: string

const save = async (name: string, kind: 'main' | 'soup', ingredient: string) => {
  await repo.saveDish({
    name,
    kind,
    items: [{ name: ingredient, section: 'tofu', quantity: { kind: 'number', value: 0.5, unit: '丁' } }],
  })
  return (await repo.load()).dishes.find((d) => d.name === name)!.id
}

beforeEach(async () => {
  cloud = await createCloud()
  today = '2026-12-23'
  repo = await cloud.open(() => today)
  soup = await save('テスト汁', 'soup', 'テスト豆腐')
  main = await save('テスト焼き', 'main', 'テスト肉')
})
afterEach(async () => {
  repo.close()
  await cloud.close()
})

const week = async (r = repo) => (await r.load()).weeks.find((w) => w.startDate === FIRST)!
const list = async (period?: { from?: string; to?: string }) => (await readList(repo, today, period)).list
const group = async () => {
  const data = await repo.load()
  return groupCandidates(await week(), data.shopping).find((g) => g.dishId === soup)!.items
}
const check = async (checked = true) => {
  const { listed } = await readList(repo, today)
  await repo.setChecked(listed.flatMap((r) => r.parts), checked)
}
/** 候補を count 回分入れて、週のIDを返す */
const fill = async (count: number) => {
  let id = ''
  for (let i = 0; i < count; i++) id = await repo.addCandidate(FIRST, soup)
  return id
}

describe('今週の副菜・汁物の候補', () => {
  it('回数分の材料が買い物リストに出て、減らすと減る', async () => {
    const id = await fill(3)
    expect(await list()).toEqual(['テスト豆腐 1.5丁'])
    await repo.removeCandidates(id, [(await group()).at(-1)!.id])
    expect(await list()).toEqual(['テスト豆腐 1丁'])
  })
  it('選ぶ画面で続けて押しても、1回分だけ', async () => {
    await Promise.all([repo.addCandidate(FIRST, soup, true), repo.addCandidate(FIRST, soup, true)])
    expect(await group()).toHaveLength(1)
  })
  it('主菜は入れられない', async () => {
    await expect(repo.addCandidate(FIRST, main)).rejects.toThrow('副菜と汁物だけ')
    await expect(
      repo.saveDish({ name: '丼', kind: 'main', items: [] }, { startDate: FIRST, candidate: true }),
    ).rejects.toThrow('副菜と汁物だけ')
    expect((await repo.load()).dishes.some((d) => d.name === '丼')).toBe(false)
  })
  it('新しい料理を登録して、そのまま候補に入れられる', async () => {
    const id = await repo.saveDish({ name: '酢の物', kind: 'side', items: [] }, { startDate: FIRST, candidate: true })
    expect(id).toBe((await week()).id)
    expect((await week()).candidates).toHaveLength(1)
  })
  it('日付に入れても戻しても、量とチェックが変わらない', async () => {
    const id = await fill(2)
    await check()
    await repo.useCandidate(id, MONDAY, (await group())[0]!)
    expect((await week()).meals).toMatchObject([{ date: MONDAY, dishId: soup, fromCandidates: true }])
    expect(await group()).toHaveLength(1)
    expect(await list()).toEqual(['テスト豆腐 1丁✓'])
    await repo.returnToCandidates(id, (await week()).meals[0]!.id)
    expect((await week()).meals).toEqual([])
    expect(await list()).toEqual(['テスト豆腐 1丁✓'])
  })
  it('買って消した候補を日付に入れても、リストに戻らない', async () => {
    const id = await fill(1)
    await check()
    const { listed } = await readList(repo, today)
    await repo.removeChecked({ parts: listed.flatMap((r) => r.parts), stapleIds: [], extraIds: [] })
    await repo.useCandidate(id, MONDAY, (await group())[0]!)
    expect(await list()).toEqual([])
  })
  it('買った後に回数を増やすと、増えた分だけ出る。減らすときは、買っていない分から外す', async () => {
    const id = await fill(1)
    await check()
    await fill(1)
    expect(await list()).toEqual(['テスト豆腐 0.5丁✓', 'テスト豆腐 0.5丁'])
    await repo.removeCandidates(id, [(await group()).at(-1)!.id])
    expect(await list()).toEqual(['テスト豆腐 0.5丁✓'])
  })
  it('同じ日に続けて押しても1回分だけ移り、別の日には次の1回分が移る', async () => {
    const id = await fill(3)
    const [first] = await group()
    await Promise.all([repo.useCandidate(id, MONDAY, first!), repo.useCandidate(id, MONDAY, first!)])
    expect(await group()).toHaveLength(2)
    // 相手がもう使った1回分を選んでも、残りの1回分を使う
    await repo.useCandidate(id, TUESDAY, first!)
    expect((await week()).meals.map((m) => m.date)).toEqual([MONDAY, TUESDAY])
    expect(await group()).toHaveLength(1)
  })
  it('残っていなければ断る。範囲外の日と、終わった週も断る', async () => {
    const id = await fill(1)
    const [only] = await group()
    await expect(repo.useCandidate(id, SECOND, only!)).rejects.toThrow('7日間に入っていません')
    await repo.useCandidate(id, MONDAY, only!)
    await expect(repo.useCandidate(id, TUESDAY, only!)).rejects.toThrow('残っていません')
    today = SECOND
    await expect(repo.addCandidate(FIRST, soup)).rejects.toThrow('終わった週')
  })
  it('期間がその週と重なれば出て、週が終わると消える', async () => {
    await fill(1)
    expect(await list({ from: '2027-01-02', to: '2027-01-02' })).toHaveLength(1)
    expect(await list({ from: SECOND })).toEqual([])
    today = '2027-01-02'
    expect(await list()).toHaveLength(1)
    today = SECOND
    expect(await list()).toEqual([])
  })
  it('相手の端末にも出る', async () => {
    const wife = await cloud.open(() => today, WIFE)
    await fill(2)
    await expect.poll(async () => (await week(wife))?.candidates?.length).toBe(2)
    wife.close()
  })
  it('料理を削除すると候補からも外れ、終わった週には当時の内容が残る', async () => {
    await fill(1)
    let data = await repo.load()
    expect(isPlanned(soup, data.weeks, today)).toBe(true)
    await repo.addCandidate(SECOND, soup)
    today = SECOND
    await repo.deleteDish(soup)
    data = await repo.load()
    expect(data.weeks[0]!.candidates).toHaveLength(1)
    expect(data.weeks[0]!.snapshot!.dishes.map((d) => d.name)).toEqual(['テスト汁'])
    expect(data.weeks[1]!.candidates).toEqual([])
  })
  it('書き出して読み込むと、同じ状態に戻る', async () => {
    const id = await fill(2)
    await repo.useCandidate(id, MONDAY, (await group())[0]!)
    await check()
    const before = await repo.exportAll()
    await repo.removeCandidates(id, [(await group())[0]!.id])
    await repo.replaceAll(parseBackup(toBackupText(before)).data)
    expect(await repo.exportAll()).toEqual(before)
  })
  it('続けて減らすと、押した分だけ、買っていない分から減る', async () => {
    const id = await fill(1)
    await check()
    await fill(2)
    const { boughtIds } = groupCandidates(await week(), (await repo.load()).shopping)[0]!
    const reduceTwice = () =>
      Promise.all([repo.reduceCandidate(id, soup, boughtIds), repo.reduceCandidate(id, soup, boughtIds)])
    await reduceTwice()
    expect(await list()).toEqual(['テスト豆腐 0.5丁✓'])
    await reduceTwice()
    expect(await list()).toEqual([])
  })
  it('足してすぐ減らすと、足した分が消えて、買った分は残る', async () => {
    const id = await fill(1)
    await check()
    const { boughtIds } = groupCandidates(await week(), (await repo.load()).shopping)[0]!
    await Promise.all([repo.addCandidate(FIRST, soup), repo.reduceCandidate(id, soup, boughtIds)])
    expect(await list()).toEqual(['テスト豆腐 0.5丁✓'])
  })
  it('前の版のアプリで料理だけが消されても、候補は出ず、書き出したファイルを読み込める', async () => {
    await fill(1)
    // 前の版は候補を知らないので、料理の一覧からだけ消える
    const db = cloud.connect(HUSBAND)
    const catalog = doc(db, 'shared', 'catalog')
    const dish = (await getDoc(catalog)).data()!.dishes.find((d: { id: string }) => d.id === soup)
    await updateDoc(catalog, { dishes: arrayRemove(dish) })
    await expect.poll(async () => (await week()).candidates).toEqual([])
    const file = parseBackup(toBackupText(await repo.exportAll()))
    await repo.replaceAll(file.data)
    expect((await week()).candidates).toEqual([])
  })
})
