import { disableNetwork, doc, enableNetwork, getDoc, updateDoc } from 'firebase/firestore'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseBackup, toBackupText } from '../domain/backup'
import { choiceWarning, groupSlots, picksOf, slotsOf, stockedKeys } from '../domain/choices'
import { namesOf } from '../domain/sameNames'
import type { Dish, DishDraft, SectionId } from '../domain/types'
import { candidatesOf } from '../domain/week'
import { openRepository, type Repository } from './repository'
import { createCloud, HUSBAND, memoryLastWeek, WIFE, type Cloud } from './testCloud'
import { readList } from './testList'

const START = '2026-12-27'
const MONDAY = '2026-12-28'
let cloud: Cloud
let today: string
let db: ReturnType<Cloud['connect']>
let repo: Repository
let curry: Dish
let pork: Dish

type Item = DishDraft['items'][number]
const item = (names: string[], value = 300, unit = 'g', section: SectionId = 'meat'): Item => ({
  name: names[0]!,
  section,
  quantity: { kind: 'number', value, unit },
  ...(names.length > 1 && { others: names.slice(1).map((name) => ({ name, section })) }),
})
const find = async (name: string) => (await repo.load()).dishes.find((d) => d.name === name)!

beforeEach(async () => {
  cloud = await createCloud()
  today = '2026-12-23'
  db = cloud.connect(HUSBAND)
  repo = await openRepository(db, { getToday: () => today, lastWeek: memoryLastWeek() })
  await repo.saveDish({ name: 'どちらでも', items: [item(['試し豚', '試し牛'])] })
  await repo.saveDish({ name: '豚だけ', items: [item(['試し豚'], 200)] })
  curry = await find('どちらでも')
  pork = await find('豚だけ')
})
afterEach(async () => {
  repo.close()
  await cloud.close()
})

const read = (r = repo) => readList(r, today)
const list = async () => (await read()).list
/** その献立の、候補のある材料で、名前の物を選ぶ。null なら「まだ決めない」 */
async function choose(sourceId: string, name: string | null, r = repo) {
  const data = await r.load()
  const names = namesOf(data.same.groups, data.ingredients)
  const dishId = data.weeks
    .flatMap((w) => [...w.meals, ...(w.batches ?? []), ...candidatesOf(w)])
    .find((m) => m.id === sourceId)!.dishId
  const dish = data.dishes.find((d) => d.id === dishId)!
  const slots = slotsOf(sourceId, dish, data.ingredients, data.shopping.choices, names, stockedKeys(data.staples, names))
  const picks = groupSlots(slots).flatMap((g) => picksOf(g, name === null ? null : names.keyOf(name)))
  const warning = choiceWarning(picks, data.shopping, names.keyOf)
  await r.choose(picks)
  return warning
}
const mealOn = async (date: string, dishId = curry.id) =>
  (await repo.load()).weeks.flatMap((w) => w.meals).find((m) => m.date === date && m.dishId === dishId)!.id
async function check(name: string, on = true) {
  const row = (await read()).listed.find((r) => r.name === name && r.checked !== on)!
  await repo.setChecked(row.parts, on)
}
const removeChecked = async () =>
  repo.removeChecked({
    parts: (await read()).listed.filter((r) => r.checked).flatMap((r) => r.parts),
    stapleIds: [],
    extraIds: [],
  })
const edit = async (dish: Dish, items: Item[]) => {
  const was = (await find(dish.name)).items
  await repo.saveDish({ id: dish.id, name: dish.name, items: items.map((i, n) => ({ ...i, was: was[n]?.id })) })
}

describe('どちらを使うか', () => {
  let id: string
  beforeEach(async () => {
    await repo.addMeal(START, START, curry.id)
    await repo.addMeal(START, MONDAY, pork.id)
    id = await mealOn(START)
  })

  it('決めるまでは1行で出し、選ぶとほかの料理の分と合算する。戻すと分かれる', async () => {
    expect(await list()).toEqual(['試し豚 200g', '試し豚か試し牛 300g'])
    await choose(id, '試し豚')
    expect(await list()).toEqual(['試し豚 500g'])
    await choose(id, '試し牛')
    expect(await list()).toEqual(['試し牛 300g', '試し豚 200g'])
    await choose(id, null)
    expect(await list()).toEqual(['試し豚 200g', '試し豚か試し牛 300g'])
  })
  it('日が違えば別々に選べ、日を変えても、料理を直しても残る', async () => {
    await repo.addMeal(START, MONDAY, curry.id)
    await choose(id, '試し牛')
    expect(await list()).toEqual(['試し牛 300g', '試し豚 200g', '試し豚か試し牛 300g'])
    const { weeks } = await repo.load()
    await repo.moveMeal(weeks[0]!.id, id, '2026-12-29')
    await edit(curry, [item(['試し豚', '試し牛', '試し鶏'], 400)])
    expect(await list()).toEqual(['試し牛 400g', '試し豚 200g', '試し豚か試し牛か試し鶏 400g'])
    await edit(curry, [item(['試し豚', '試し鶏'], 400)])
    expect(await list()).toEqual(['試し豚 200g', '試し豚か試し鶏 800g'])
  })
  it('決める前のチェックは、決めても、戻しても引き継ぐ', async () => {
    await check('試し豚か試し牛')
    expect(await choose(id, '試し牛')).toBeUndefined()
    expect(await list()).toEqual(['試し牛 300g✓', '試し豚 200g'])
    await choose(id, null)
    expect(await list()).toEqual(['試し豚 200g', '試し豚か試し牛 300g✓'])
    await check('試し豚か試し牛', false)
    await choose(id, '試し牛')
    expect(await list()).toEqual(['試し牛 300g', '試し豚 200g'])
  })
  it('決める前に買って消した物も、家にある物も引き継ぐ', async () => {
    await check('試し豚か試し牛')
    await removeChecked()
    await choose(id, '試し牛')
    expect(await list()).toEqual(['試し豚 200g'])
    await repo.addMeal(START, MONDAY, curry.id)
    const monday = await mealOn(MONDAY)
    await repo.setAtHome((await read()).listed.find((r) => r.name === '試し豚か試し牛')!.parts, true)
    await choose(monday, '試し牛')
    expect((await read()).homeList).toEqual(['試し牛 300g'])
  })
  it('チェックした後に別の候補へ変えると、確かめたうえで、まだ買っていない物として出す。戻すとチェックも戻る', async () => {
    await choose(id, '試し豚')
    await check('試し豚')
    expect(await choose(id, '試し牛')).toContain('「試し牛」')
    expect(await list()).toEqual(['試し牛 300g', '試し豚 200g✓'])
    expect(await choose(id, '試し豚')).toBeUndefined()
    expect(await list()).toEqual(['試し豚 500g✓'])
    await removeChecked()
    expect(await choose(id, '試し牛')).toBeDefined()
    expect(await list()).toEqual(['試し牛 300g'])
  })
  it('後から候補を足しても、付けてあったチェックが残る', async () => {
    await check('試し豚')
    await edit(pork, [item(['試し豚', '試し鶏'], 200)])
    expect(await list()).toEqual(['試し豚か試し牛 300g', '試し豚か試し鶏 200g✓'])
  })
  it('同じ料理に豚肉だけの行もあっても、印が混ざらない', async () => {
    await edit(curry, [item(['試し豚', '試し牛']), item(['試し豚'], 100)])
    await check('試し豚か試し牛')
    await choose(id, '試し牛')
    expect(await list()).toEqual(['試し牛 300g✓', '試し豚 300g'])
    await choose(id, '試し豚')
    expect(await list()).toEqual(['試し豚 600g'])
  })
  it('前からある豚肉だけの行に、候補のある行を足しても混ざらない', async () => {
    await check('試し豚')
    await edit(pork, [item(['試し豚'], 200), item(['試し豚', '試し鶏'], 50)])
    expect(await list()).toEqual(['試し豚 200g✓', '試し豚か試し牛 300g', '試し豚か試し鶏 50g'])
  })
  it('候補どうしを同じ物にすると、普通の材料になり、選んだ物のチェックが残る', async () => {
    await choose(id, '試し牛')
    await check('試し牛')
    await repo.saveGroup(['試し豚', '試し牛'])
    expect(await list()).toEqual(['試し豚 300g✓', '試し豚 200g'])
  })
  it('選んでも、同じ献立のほかの材料の印は消えない', async () => {
    await edit(curry, [item(['試し豚', '試し牛']), item(['試し玉'], 1, '袋')])
    await check('試し玉')
    await repo.setAtHome((await read()).listed.find((r) => r.name === '試し豚か試し牛')!.parts, true)
    await choose(id, '試し牛')
    expect(await list()).toEqual(['試し玉 1袋✓', '試し豚 200g'])
    await choose(id, null)
    expect(await list()).toEqual(['試し玉 1袋✓', '試し豚 200g'])
  })
  it('買っていない候補に、前の候補のチェックが付かない。買った候補に戻せば、間に「まだ決めない」を挟んでも戻る', async () => {
    await choose(id, '試し豚')
    await check('試し豚')
    await choose(id, '試し牛')
    await choose(id, null)
    expect(await list()).toContain('試し豚か試し牛 300g')
    await choose(id, '試し牛')
    expect(await list()).toContain('試し牛 300g')
    await choose(id, null)
    await choose(id, '試し豚')
    expect(await list()).toEqual(['試し豚 500g✓'])
    await choose(id, '試し牛')
    expect(await list()).toContain('試し牛 300g')
  })
  it('候補の順番を変えても、減らしても、決める前に買った印が残る', async () => {
    await check('試し豚か試し牛')
    await edit(curry, [item(['試し牛', '試し豚'])])
    expect(await list()).toEqual(['試し牛か試し豚 300g✓', '試し豚 200g'])
    await removeChecked()
    await edit(curry, [item(['試し牛'])])
    expect(await list()).toEqual(['試し豚 200g'])
  })
  it('選んでいた候補を料理から消すと、買っていない物として「まだ決めない」に戻り、足し直しても選んだことにならない', async () => {
    await choose(id, '試し牛')
    await check('試し牛')
    await edit(curry, [item(['試し豚'])])
    expect(await list()).toEqual(['試し豚 500g'])
    await edit(curry, [item(['試し豚', '試し牛'])])
    expect(await list()).toEqual(['試し豚 200g', '試し豚か試し牛 300g'])
  })
  it('まったく別の材料に書き換えた行には、前の材料の印も、選んだことも引き継がない', async () => {
    await choose(id, '試し豚')
    await choose(id, null)
    await check('試し豚か試し牛')
    await removeChecked()
    await edit(curry, [item(['試し鶏'])])
    expect(await list()).toEqual(['試し鶏 300g', '試し豚 200g'])
    await edit(curry, [item(['試し羊', '試し魚'])])
    expect(await list()).toEqual(['試し豚 200g', '試し羊か試し魚 300g'])
  })
  it('候補どうしを同じ物にした後で、片方を料理から消しても、チェックが残る', async () => {
    await choose(id, '試し牛')
    await check('試し牛')
    await repo.saveGroup(['試し豚', '試し牛'])
    await edit(curry, [item(['試し豚'])])
    expect(await list()).toEqual(['試し豚 300g✓', '試し豚 200g'])
  })
  it('外した献立では選べない。終わった週は変えられないが、選んだ物は見られる', async () => {
    await choose(id, '試し牛')
    const { shopping, weeks } = await repo.load()
    today = '2027-03-01'
    await expect(choose(id, null)).rejects.toThrow('終わった週')
    // 印は古くなると消えるが、選んだ物は残る
    await repo.addMeal('2027-03-07', '2027-03-07', pork.id)
    await check('試し豚')
    expect((await repo.load()).shopping.choices).toEqual(shopping.choices)
    today = '2026-12-23'
    await repo.removeMeal(weeks[0]!.id, id)
    const slot = { sourceId: id, itemId: 'x', options: [], first: 'x', chosen: null }
    await expect(repo.choose([{ slot, to: null }])).rejects.toThrow('外れています')
  })
})

describe('常備品', () => {
  it('決めていなくても、候補のどれかが「ある」なら家にある物に入り、戻せる', async () => {
    await repo.addMeal(START, START, curry.id)
    await repo.saveStaple({ name: '試し牛', amount: '', section: 'meat' })
    const { list: listed, home } = await read()
    expect(listed).toEqual([])
    expect(home.map((r) => [r.name, r.stocked])).toEqual([['試し豚か試し牛', ['試し牛']]])
    const id = await mealOn(START)
    await choose(id, '試し豚')
    expect(await list()).toEqual(['試し豚 300g'])
    await choose(id, null)
    await repo.setAtHome((await read()).home[0]!.parts, false)
    expect(await list()).toEqual(['試し豚か試し牛 300g'])
  })
})

describe('副菜・汁物の候補と作り置き', () => {
  it('増やした分も同じ選び方になり、日付に移しても残る', async () => {
    await repo.saveDish({ name: 'きのこ汁', kind: 'soup', items: [item(['試ししめじ', '試しえのき'], 1, '袋', 'produce')] })
    const soup = await find('きのこ汁')
    const weekId = await repo.addCandidate(START, soup.id)
    expect(await list()).toEqual(['試ししめじか試しえのき 1袋'])
    const [first] = candidatesOf((await repo.load()).weeks[0])
    await choose(first!.id, '試しえのき')
    await repo.addCandidate(START, soup.id)
    expect(await list()).toEqual(['試しえのき 2袋'])
    await repo.useCandidate(weekId, START, first!)
    expect(await list()).toEqual(['試しえのき 2袋'])
    await choose(first!.id, null)
    expect(await list()).toEqual(['試しえのき 1袋', '試ししめじか試しえのき 1袋'])
  })
  it('作り置きも、作る週で選べる', async () => {
    await repo.addBatch(START, curry.id)
    await choose((await repo.load()).weeks[0]!.batches![0]!.id, '試し牛')
    expect(await list()).toEqual(['試し牛 300g'])
  })
})

describe('2人での共有と、古い版', () => {
  it('圏外で選んでも、電波が戻ると相手に届く', async () => {
    await repo.addMeal(START, START, curry.id)
    const other = await cloud.open(() => today, WIFE)
    await disableNetwork(db)
    await choose(await mealOn(START), '試し牛')
    expect(await list()).toEqual(['試し牛 300g'])
    await enableNetwork(db)
    await expect.poll(async () => (await read(other)).list).toEqual(['試し牛 300g'])
    other.close()
  })
  it('圏外で付けたチェックは、その間に相手が候補を選んでも効く', async () => {
    await repo.addMeal(START, START, curry.id)
    const other = await cloud.open(() => today, WIFE)
    await disableNetwork(db)
    await check('試し豚か試し牛')
    await choose(await mealOn(START), '試し牛', other)
    await enableNetwork(db)
    await expect.poll(async () => (await read(other)).list).toEqual(['試し牛 300g✓'])
    await expect.poll(list).toEqual(['試し牛 300g✓'])
    other.close()
  })
  it('古い版が候補の材料を一覧から消しても、候補は残る', async () => {
    await repo.addMeal(START, START, curry.id)
    const ref = doc(db, 'shared', 'catalog')
    const ingredients = (await getDoc(ref)).data()!.ingredients as { name: string }[]
    expect(ingredients.map((i) => i.name)).toContain('試し牛')
    await updateDoc(ref, { ingredients: ingredients.filter((i) => i.name !== '試し牛') })
    await choose(await mealOn(START), '試し牛')
    const { listed, data } = await read()
    expect(listed.map((r) => [r.name, r.section])).toEqual([['試し牛', 'meat']])
    expect(data.ingredients.some((i) => i.name === '試し牛')).toBe(true)
  })
  it('売り場は、ほかの料理と共有する', async () => {
    await repo.saveDish({ name: '牛', items: [item(['試し牛'], 1, 'g', 'frozen')], seenSections: { 試し牛: 'meat' } })
    await repo.addMeal(START, START, curry.id)
    await choose(await mealOn(START), '試し牛')
    expect((await read()).listed[0]!.section).toBe('frozen')
  })
})

describe('書き出しと読み込み', () => {
  it('候補と選んだ物を含めて、同じ状態に戻る', async () => {
    await repo.addMeal(START, START, curry.id)
    await choose(await mealOn(START), '試し牛')
    const before = await repo.load()
    const text = toBackupText(await repo.exportAll())
    await choose(await mealOn(START), null)
    await expect.poll(() => repo.status().unsent).toBe(false)
    await repo.replaceAll(parseBackup(text).data)
    expect(await repo.load()).toEqual(before)
    expect(await list()).toEqual(['試し牛 300g'])
  })
  it('前の版のファイルも読め、選んだ物のおかしいファイルは断る', async () => {
    const data = await repo.exportAll()
    const { choices: _choices, ...shopping } = data.shopping!
    const old = { ...JSON.parse(toBackupText({ ...data, shopping })), format: 8 }
    await repo.replaceAll(parseBackup(JSON.stringify(old)).data)
    expect((await repo.load()).shopping.choices).toEqual({})
    const bad = { ...data, shopping: { ...data.shopping!, choices: { a: { b: 1 } } } }
    expect(() => parseBackup(toBackupText(bad as never))).toThrow('壊れている')
  })
})
