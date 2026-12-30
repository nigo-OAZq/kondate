import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildLines, formatLine } from '../domain/shopping'
import type { Repository } from './repository'
import { createCloud, WIFE, type Cloud } from './testCloud'

const START = '2026-12-27'
let cloud: Cloud
let husband: Repository
let wife: Repository
const today = () => '2026-12-23'
let wifeToday = today()

beforeEach(async () => {
  cloud = await createCloud()
  wifeToday = today()
  ;[husband, wife] = await Promise.all([cloud.open(today), cloud.open(() => wifeToday, WIFE)])
})
afterEach(async () => {
  husband.close()
  wife.close()
  await cloud.close()
})

const dish = async (repo: Repository, name: string) =>
  (await repo.load()).dishes.find((d) => d.name === name)!
/** 相手の変更が届くまで待つ */
const eventually = (check: () => Promise<void>) => expect.poll(async () => {
  await check()
  return true
}).toBe(true)

describe('2人で同じデータを使う', () => {
  it('同時に初めて開いても、定番は15品だけ', async () => {
    const [a, b] = await Promise.all([husband.load(), wife.load()])
    expect(a.dishes).toHaveLength(15)
    expect(b).toEqual(a)
  })
  it('同時に入れた献立は、同じ週に両方残り、同じ買い物リストに合算される', async () => {
    const [curry, nikujaga] = [await dish(husband, 'カレーライス'), await dish(wife, '肉じゃが')]
    const ids = await Promise.all([
      husband.addMeal(START, START, curry.id),
      wife.addMeal(START, START, nikujaga.id),
    ])
    expect(ids[0]).toBe(ids[1])
    for (const repo of [husband, wife]) {
      await eventually(async () => {
        const { weeks, dishes, ingredients } = await repo.load()
        expect(weeks).toHaveLength(1)
        const lines = buildLines(weeks[0]!, dishes, ingredients)
        expect(formatLine(lines.find((l) => l.name === '玉ねぎ')!)).toBe('2個')
      })
    }
  })
  it('同時に作っても、日付が重なる週は1つしかできない', async () => {
    const curry = await dish(husband, 'カレーライス')
    const results = await Promise.allSettled([
      husband.addMeal(START, START, curry.id),
      wife.addMeal('2026-12-28', '2026-12-28', curry.id),
    ])
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
  })
  it('同じ新しい材料を同時に登録しても、材料は1つ', async () => {
    const draft = (name: string) => ({
      name,
      servings: 2,
      items: [
        { name: 'なす', section: 'produce' as const, quantity: { kind: 'text' as const, text: '適量' } },
      ],
    })
    await Promise.all([husband.saveDish(draft('焼きなす')), wife.saveDish(draft('なす炒め'))])
    await eventually(async () => {
      const { dishes, ingredients } = await husband.load()
      expect(dishes).toHaveLength(17)
      expect(ingredients.filter((i) => i.name === 'なす')).toHaveLength(1)
    })
  })
  it('別々の行へのチェックは両方残り、消した物はチェックしても復活しない', async () => {
    const curry = await dish(husband, 'カレーライス')
    const id = await husband.addMeal(START, START, curry.id)
    await husband.addExtra(START, { name: '洗剤', amount: '', section: 'household' })
    await eventually(async () => {
      expect((await wife.load()).weeks[0]?.shopping?.extras).toHaveLength(1)
    })
    const { weeks, dishes, ingredients } = await wife.load()
    const [a, b] = buildLines(weeks[0]!, dishes, ingredients)
    const extraId = weeks[0]!.shopping!.extras[0]!.id
    await Promise.all([
      husband.setChecked(id, a!, true),
      wife.setChecked(id, b!, true),
      husband.removeExtra(id, extraId),
      wife.setExtraChecked(id, extraId, true),
    ])
    for (const repo of [husband, wife]) {
      await eventually(async () => {
        const { shopping } = (await repo.load()).weeks[0]!
        expect(shopping!.checks.map((c) => c.name).sort()).toEqual([a!.name, b!.name].sort())
        expect(shopping!.extras).toEqual([])
      })
    }
  })
  it('相手の端末だけ日付が進んで書き残した週は、変えられず、中身も消えない', async () => {
    const [curry, soup] = [await dish(husband, 'カレーライス'), await dish(husband, 'みそ汁')]
    const id = await husband.addMeal(START, START, curry.id)
    await husband.addBatch(START, soup.id)
    wifeToday = '2027-01-03'
    await wife.saveDish({ id: soup.id, name: '豚汁', servings: 2, items: [] })
    await expect(husband.addMeal(START, START, soup.id)).rejects.toThrow('終わった週')
    await expect(husband.changeStartDate(id, '2026-12-28')).rejects.toThrow('終わった週')
    await husband.deleteDish(curry.id)
    await eventually(async () => {
      const [week] = (await husband.load()).weeks
      expect(week).toMatchObject({ startDate: START, meals: [{ dishId: curry.id }] })
      expect(week!.batches).toHaveLength(1)
      expect(week!.snapshot!.dishes.map((d) => d.name).sort()).toEqual(['みそ汁', 'カレーライス'].sort())
    })
  })
  it('同じ料理を編集していたら、後から保存した人に知らせ、先の変更は消えない', async () => {
    const opened = await dish(husband, 'みそ汁')
    const edit = (name: string) => ({
      id: opened.id,
      name,
      servings: 2,
      items: [],
      baseUpdatedAt: opened.updatedAt,
    })
    await wife.saveDish(edit('豚汁'))
    await expect(husband.saveDish(edit('けんちん汁'))).rejects.toThrow('相手が先に')
    await eventually(async () => {
      expect((await husband.load()).dishes.find((d) => d.id === opened.id)!.name).toBe('豚汁')
    })
    await expect(husband.deleteDish(opened.id, opened.updatedAt)).rejects.toThrow('相手が先に')
    await wife.deleteDish(opened.id)
    await expect(husband.saveDish(edit('けんちん汁'))).rejects.toThrow('削除しました')
  })
  it('料理の編集中に相手が変えた売り場を、触っていなければ戻さない', async () => {
    const [soup, tofu] = [await dish(husband, 'みそ汁'), await dish(wife, '冷ややっこ')]
    const item = (section: 'tofu' | 'other') => ({
      name: '豆腐',
      section,
      quantity: { kind: 'text' as const, text: '適量' },
    })
    const base = { servings: 2, seenSections: { 豆腐: 'tofu' as const } }
    await wife.saveDish({ ...base, id: tofu.id, name: tofu.name, items: [item('other')] })
    await husband.saveDish({ ...base, id: soup.id, name: soup.name, items: [item('tofu')] })
    const { ingredients } = await husband.load()
    expect(ingredients.find((i) => i.name === '豆腐')!.section).toBe('other')
  })
  it('最後に見ていた週は、相手に伝わらない', async () => {
    const curry = await dish(husband, 'カレーライス')
    const id = await husband.addMeal(START, START, curry.id)
    await husband.rememberWeek(id)
    await eventually(async () => expect((await wife.load()).weeks).toHaveLength(1))
    expect((await husband.load()).lastWeekId).toBe(id)
    expect((await wife.load()).lastWeekId).toBeUndefined()
  })
})
