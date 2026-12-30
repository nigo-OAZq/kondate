import { disableNetwork, enableNetwork, doc, getDoc } from 'firebase/firestore'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Period } from '../domain/shopping'
import type { Dish } from '../domain/types'
import { openRepository, type Repository } from './repository'
import { SHOPPING_ID } from './shoppingDoc'
import { createCloud, HUSBAND, memoryLastWeek, WIFE, type Cloud } from './testCloud'
import { readList } from './testList'

const START = '2026-12-27'
const MONDAY = '2026-12-28'
const NEXT = '2027-01-03'
let cloud: Cloud
let today: string
let db: ReturnType<Cloud['connect']>
let repo: Repository
/** 芋1個と塩少々 */
let small: Dish
/** 芋2個 */
let large: Dish

const potatoes = (value: number) => ({
  name: 'テスト芋',
  section: 'produce' as const,
  quantity: { kind: 'number' as const, value, unit: '個' },
})
const salt = {
  name: 'テスト塩',
  section: 'pantry' as const,
  quantity: { kind: 'text' as const, text: '少々' },
}
const open = () => openRepository(db, { getToday: () => today, lastWeek: memoryLastWeek() })

beforeEach(async () => {
  cloud = await createCloud()
  today = '2026-12-23'
  db = cloud.connect(HUSBAND)
  repo = await open()
  await repo.saveDish({ name: '小', items: [potatoes(1), salt] })
  await repo.saveDish({ name: '大', items: [potatoes(2)] })
  const { dishes } = await repo.load()
  small = dishes.find((d) => d.name === '小')!
  large = dishes.find((d) => d.name === '大')!
})
afterEach(async () => {
  repo.close()
  await cloud.close()
})

const read = (period?: Period) => readList(repo, today, period)
const list = async (period?: Period) => (await read(period)).list
/** その名前の、まだチェックしていない行を押す */
async function check(name: string, period?: Period) {
  const { listed } = await read(period)
  await repo.setChecked(listed.find((r) => r.name === name && !r.checked)!.parts, true)
}
/** 見えているチェック済みの行を全部消す */
async function removeChecked(period?: Period) {
  const { data, listed } = await read(period)
  return repo.removeChecked({
    parts: listed.filter((r) => r.checked).flatMap((r) => r.parts),
    stapleIds: data.shopping.bought.map((b) => b.id),
    extraIds: data.shopping.extras.filter((e) => e.checked).map((e) => e.id),
  })
}
const sourcesInCloud = async () =>
  Object.keys((await getDoc(doc(db, 'shopping', SHOPPING_ID))).data()?.sources ?? {})

describe('チェックした物を削除', () => {
  it('買って消した後に献立を足すと、足した分だけが出る', async () => {
    await repo.addMeal(START, START, small.id)
    await check('テスト芋')
    await removeChecked()
    expect(await list()).toEqual(['テスト塩 適量'])
    await repo.addMeal(NEXT, NEXT, large.id)
    expect(await list()).toEqual(['テスト芋 2個', 'テスト塩 適量'])
  })
  it('消した後で料理の分量を増やしても出ない。開き直しても同じ', async () => {
    await repo.addMeal(START, START, small.id)
    await check('テスト芋')
    await removeChecked()
    await repo.saveDish({ id: small.id, name: '小', items: [potatoes(5), salt] })
    expect(await list()).toEqual(['テスト塩 適量'])
    await expect.poll(() => repo.status().unsent).toBe(false)
    repo.close()
    repo = await open()
    expect(await list()).toEqual(['テスト塩 適量'])
  })
  it('消した後で単位を変えても出ない。消したときに別の行で残っていた単位は出る', async () => {
    const grams = { ...potatoes(1), quantity: { kind: 'number' as const, value: 200, unit: 'g' } }
    await repo.saveDish({ id: small.id, name: '小', items: [potatoes(1), grams, salt] })
    await repo.addMeal(START, START, small.id)
    const { listed } = await read()
    await repo.setChecked(listed.find((r) => r.measure?.unit === '個')!.parts, true)
    await removeChecked()
    expect(await list()).toEqual(['テスト芋 200g', 'テスト塩 適量'])
    const { parts } = (await read()).listed.find((r) => r.name === 'テスト塩')!
    await repo.setChecked(parts, true)
    await removeChecked()
    const spoon = { kind: 'number' as const, value: 2, unit: '大さじ' }
    const bag = { kind: 'number' as const, value: 1, unit: '袋' }
    await repo.saveDish({
      id: small.id,
      name: '小',
      items: [{ ...grams, quantity: bag }, grams, { ...salt, quantity: spoon }],
    })
    expect(await list()).toEqual(['テスト芋 200g'])
    // 後から足した献立の分は、変えた後の単位で出る
    await repo.addMeal(START, MONDAY, small.id)
    expect((await list()).sort()).toEqual(['テスト塩 大さじ2', 'テスト芋 1袋', 'テスト芋 400g'].sort())
  })
  it('期間を絞って消しても、期間の外の献立の分は残る', async () => {
    await repo.addMeal(START, START, small.id)
    await repo.addMeal(START, MONDAY, large.id)
    const period = { to: START }
    expect(await list(period)).toEqual(['テスト芋 1個', 'テスト塩 適量'])
    await check('テスト芋', period)
    expect(await list()).toEqual(['テスト芋 1個✓', 'テスト芋 2個', 'テスト塩 適量'])
    await removeChecked(period)
    expect(await list()).toEqual(['テスト芋 2個', 'テスト塩 適量'])
  })
  it('チェックした後に増えた分は、消さずに残す', async () => {
    await repo.addMeal(START, START, small.id)
    await check('テスト芋')
    await repo.saveDish({ id: small.id, name: '小', items: [potatoes(3), salt] })
    expect(await list()).toEqual(['テスト芋 1個✓', 'テスト芋 2個', 'テスト塩 適量'])
    await removeChecked()
    expect(await list()).toEqual(['テスト芋 2個', 'テスト塩 適量'])
    await check('テスト芋')
    await removeChecked()
    expect(await list()).toEqual(['テスト塩 適量'])
  })
  it('元に戻すと、手で足した物の並び順も、2回に分けて買った分も、消す前と同じになる', async () => {
    await repo.addMeal(START, START, small.id)
    await check('テスト芋')
    await removeChecked()
    await repo.addMeal(START, MONDAY, large.id)
    for (const name of ['洗剤', 'ラップ', '電池']) {
      await repo.addExtra({ name, amount: '', section: 'household' })
    }
    const { extras } = (await repo.load()).shopping
    await repo.setExtraChecked(extras[0]!.id, true)
    await repo.setExtraChecked(extras[2]!.id, true)
    await check('テスト芋')
    await check('テスト塩')
    const before = await read()
    const undo = await removeChecked()
    expect(await list()).toEqual([])
    expect((await repo.load()).shopping.extras.map((e) => e.name)).toEqual(['ラップ'])
    await undo()
    const after = await read()
    expect(after.list).toEqual(before.list)
    expect(after.list).toEqual(['テスト芋 2個✓', 'テスト塩 適量✓'])
    expect(after.data.shopping).toEqual(before.data.shopping)
  })
  it('押す直前に相手がチェックを外した行は、消えない', async () => {
    await repo.addMeal(START, START, small.id)
    const { parts } = (await read()).listed[0]!
    await repo.setChecked(parts, true)
    await repo.setChecked(parts, false)
    await repo.removeChecked({ parts, stapleIds: [], extraIds: [] })
    expect(await list()).toEqual(['テスト芋 1個', 'テスト塩 適量'])
  })
  it('圏外で消して元に戻したことも、電波が戻ると相手に届く', async () => {
    const wife = await cloud.open(() => today, WIFE)
    await repo.addMeal(START, START, small.id)
    await repo.addExtra({ name: '洗剤', amount: '', section: 'household' })
    await disableNetwork(db)
    await repo.setExtraChecked((await repo.load()).shopping.extras[0]!.id, true)
    await check('テスト塩')
    const undo = await removeChecked()
    await undo()
    await check('テスト芋')
    await repo.setChecked((await read()).listed.find((r) => r.name === 'テスト塩')!.parts, false)
    await removeChecked()
    expect(await list()).toEqual(['テスト塩 適量'])
    expect(repo.status().unsent).toBe(true)
    await enableNetwork(db)
    await expect.poll(async () => (await readList(wife, today)).list).toEqual(['テスト塩 適量'])
    await expect.poll(async () => (await wife.load()).shopping.extras).toEqual([])
    wife.close()
  })
})

describe('圏外の操作が、相手の操作の後に届いたとき', () => {
  let wife: Repository
  beforeEach(async () => {
    wife = await cloud.open(() => today, WIFE)
    await repo.addMeal(START, START, small.id)
  })
  afterEach(() => wife.close())
  const row = async (r: Repository, name: string) =>
    (await readList(r, today)).listed.find((l) => l.name === name)!
  /** repo が圏外で act をし、その間に相手が meanwhile をした後の、2人のリスト */
  async function late(act: () => Promise<unknown>, meanwhile: () => Promise<unknown>) {
    await disableNetwork(db)
    await act()
    await meanwhile()
    await expect.poll(() => wife.status().unsent).toBe(false)
    await enableNetwork(db)
    await expect.poll(() => repo.status().unsent).toBe(false)
    await expect.poll(async () => (await wife.load()).shopping).toEqual((await repo.load()).shopping)
    const [mine, hers] = [await readList(repo, today), await readList(wife, today)]
    expect([hers.list, hers.homeList]).toEqual([mine.list, mine.homeList])
    return mine
  }
  const checkedByBoth = async () => {
    await check('テスト芋')
    await expect.poll(async () => (await row(wife, 'テスト芋')).checked).toBe(true)
  }

  it('先に増えていた分は、知らずに削除しても残る', async () => {
    await checkedByBoth()
    await disableNetwork(db)
    await wife.saveDish({ id: small.id, name: '小', items: [potatoes(3), salt] })
    await removeChecked()
    await enableNetwork(db)
    for (const r of [repo, wife]) {
      await expect
        .poll(async () => (await readList(r, today)).list)
        .toEqual(['テスト芋 2個', 'テスト塩 適量'])
    }
  })
  it('「家にある」が後なら、チェックより「家にある」が効く', async () => {
    const { list, homeList } = await late(
      async () => repo.setAtHome('テスト芋', (await row(repo, 'テスト芋')).parts, true),
      async () => wife.setChecked((await row(wife, 'テスト芋')).parts, true),
    )
    expect([list, homeList]).toEqual([['テスト塩 適量'], ['テスト芋 1個']])
  })
  it('チェックを外したのが後なら、削除されていても買う物に戻る', async () => {
    await checkedByBoth()
    const { list } = await late(
      async () => repo.setChecked((await row(repo, 'テスト芋')).parts, false),
      async () =>
        wife.removeChecked({
          parts: (await row(wife, 'テスト芋')).parts,
          stapleIds: [],
          extraIds: [],
        }),
    )
    expect(list).toEqual(['テスト芋 1個', 'テスト塩 適量'])
  })
  it('削除した後に、まだ開始日の変更を知らない端末が印を付けても、買った物は戻らない', async () => {
    await repo.addMeal(START, '2027-01-02', large.id)
    await repo.addMeal('2027-01-10', '2027-01-10', small.id)
    await check('テスト芋', { to: '2027-01-02' })
    await removeChecked({ to: '2027-01-02' })
    await disableNetwork(db)
    const weekId = (await repo.load()).weeks[0]!.id
    await expect.poll(async () => (await wife.load()).weeks.length).toBe(2)
    await wife.changeStartDate(weekId, '2027-01-02')
    today = NEXT
    await check('テスト塩')
    await enableNetwork(db)
    await expect.poll(async () => (await repo.load()).weeks[0]!.startDate).toBe('2027-01-02')
    await expect.poll(() => repo.status().unsent).toBe(false)
    const { shopping, weeks } = await repo.load()
    expect(Object.keys(shopping.sources)).toContain(weeks[0]!.meals[1]!.id)
  })
})

describe('リストの作り直し', () => {
  it('チェックの後に献立を足すと別の行に出て、外すと元に戻る', async () => {
    const id = await repo.addMeal(START, START, small.id)
    await check('テスト芋')
    await repo.addMeal(START, MONDAY, large.id)
    expect(await list()).toEqual(['テスト芋 1個✓', 'テスト芋 2個', 'テスト塩 適量'])
    await repo.removeMeal(id, (await repo.load()).weeks[0]!.meals[1]!.id)
    expect(await list()).toEqual(['テスト芋 1個✓', 'テスト塩 適量'])
    await repo.setChecked((await read()).listed[0]!.parts, false)
    expect(await list()).toEqual(['テスト芋 1個', 'テスト塩 適量'])
  })
  it('開始日を変えても、チェックと「家にある」が残る', async () => {
    const id = await repo.addMeal(START, START, small.id)
    await check('テスト芋')
    const row = (await read()).listed.find((r) => r.name === 'テスト塩')!
    await repo.setAtHome('テスト塩', row.parts, true)
    await repo.changeStartDate(id, '2026-12-26')
    const after = await read()
    expect([after.list, after.homeList]).toEqual([['テスト芋 1個✓'], ['テスト塩 適量']])
  })
  it('過ぎた日の献立の分は消える', async () => {
    await repo.addMeal(START, START, small.id)
    await repo.addMeal(START, MONDAY, large.id)
    today = MONDAY
    expect(await list()).toEqual(['テスト芋 2個'])
  })
  it('外して入れ直した料理の材料は、また出る', async () => {
    const id = await repo.addMeal(START, START, small.id)
    await check('テスト芋')
    await removeChecked()
    await repo.removeMeal(id, (await repo.load()).weeks[0]!.meals[0]!.id)
    await repo.addMeal(START, START, small.id)
    expect(await list()).toEqual(['テスト芋 1個', 'テスト塩 適量'])
  })
  it('終わった週の印は、しばらくたってから保存先から消える', async () => {
    await repo.addMeal(START, START, small.id)
    await repo.addMeal(NEXT, NEXT, small.id)
    await check('テスト芋')
    await expect.poll(sourcesInCloud).toHaveLength(2)
    today = NEXT
    await check('テスト塩')
    await expect.poll(() => repo.status().unsent).toBe(false)
    expect(await sourcesInCloud()).toHaveLength(2)
    // 相手の変更が遅れて届いてもよいように、しばらく残してから消す
    today = '2027-02-14'
    await repo.addMeal(today, today, small.id)
    await check('テスト塩')
    const { weeks } = await repo.load()
    await expect.poll(sourcesInCloud).toEqual([weeks[2]!.meals[0]!.id])
  })
})

describe('「家にある」と、手で足した物', () => {
  it('「家にある」は、後から足した献立の分には効かず、元に戻せる', async () => {
    await repo.addMeal(START, START, small.id)
    await repo.setAtHome('テスト芋', (await read()).listed[0]!.parts, true)
    await repo.addMeal(START, MONDAY, large.id)
    const { list, homeList, home } = await read()
    expect([list, homeList]).toEqual([['テスト芋 2個', 'テスト塩 適量'], ['テスト芋 1個']])
    await repo.setAtHome('テスト芋', home[0]!.parts, false)
    expect((await read()).list).toEqual(['テスト芋 3個', 'テスト塩 適量'])
  })
  it('チェックした行で押すと、チェックが外れて「家にある」に移る', async () => {
    await repo.addMeal(START, START, small.id)
    await check('テスト芋')
    await repo.setAtHome('テスト芋', (await read()).listed[0]!.parts, true)
    const { list, homeList } = await read()
    expect([list, homeList]).toEqual([['テスト塩 適量'], ['テスト芋 1個']])
  })
  it('献立が1つもなくても足せて、チェックと削除ができ、開き直しても残る', async () => {
    await repo.addExtra({ name: ' ラップ ', amount: '', section: 'household' })
    await repo.addExtra({ name: '洗剤', amount: '2本', section: 'household' })
    const [wrap] = (await repo.load()).shopping.extras
    await repo.setExtraChecked(wrap!.id, true)
    await expect.poll(() => repo.status().unsent).toBe(false)
    repo.close()
    repo = await open()
    expect((await repo.load()).shopping.extras).toMatchObject([
      { name: 'ラップ', checked: true },
      { name: '洗剤', checked: false },
    ])
    await repo.removeExtra(wrap!.id)
    expect((await repo.load()).shopping.extras).toMatchObject([{ name: '洗剤' }])
  })
})

describe('献立の料理の日を変える', () => {
  const mealAt = async (index = 0) => (await repo.load()).weeks[0]!.meals[index]!

  it('買って消した材料も、チェックも、そのまま', async () => {
    const id = await repo.addMeal(START, START, small.id)
    await check('テスト芋')
    await removeChecked()
    await check('テスト塩')
    await repo.moveMeal(id, (await mealAt()).id, MONDAY)
    expect((await mealAt()).date).toBe(MONDAY)
    expect(await list()).toEqual(['テスト塩 適量✓'])
  })
  it('同じ料理がある日、7日間の外、外した料理、終わった週は断る', async () => {
    const id = await repo.addMeal(START, START, small.id)
    await repo.addMeal(START, MONDAY, small.id)
    const { id: mealId } = await mealAt()
    await expect(repo.moveMeal(id, mealId, MONDAY)).rejects.toThrow('もう同じ料理')
    await expect(repo.moveMeal(id, mealId, NEXT)).rejects.toThrow('7日間')
    await expect(repo.moveMeal(id, 'x', MONDAY)).rejects.toThrow('外れています')
    today = NEXT
    await expect(repo.moveMeal(id, mealId, '2026-12-29')).rejects.toThrow('終わった週')
  })
})

describe('売り場の順番', () => {
  it('変えた順番が残り、続けて押した分も効く', async () => {
    await Promise.all([repo.moveSection('fish', -1), repo.moveSection('fish', -1)])
    repo.close()
    repo = await open()
    expect((await repo.load()).sectionOrder.slice(0, 3)).toEqual(['fish', 'produce', 'meat'])
  })
})
