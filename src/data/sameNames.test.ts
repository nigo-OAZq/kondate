import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { namesOf } from '../domain/sameNames'
import type { DishDraft } from '../domain/types'
import type { Repository } from './repository'
import { SEED_SAME } from './seed'
import { readList } from './testList'
import { createCloud, WIFE, type Cloud } from './testCloud'

let cloud: Cloud
let husband: Repository
let wife: Repository
const TODAY = '2026-12-23'
const SUNDAY = '2026-12-27'

beforeEach(async () => {
  cloud = await createCloud()
  ;[husband, wife] = await Promise.all([cloud.open(() => TODAY), cloud.open(() => TODAY, WIFE)])
})
afterEach(async () => {
  husband.close()
  wife.close()
  await cloud.close()
})

const items = (names: string[], section: DishDraft['items'][number]['section'] = 'pantry') =>
  names.map((name) => ({ name, section, quantity: { kind: 'number' as const, value: 1, unit: '大さじ' } }))
const find = async (name: string) => (await husband.load()).dishes.find((d) => d.name === name)!
/** 料理を登録し、日曜の献立に入れる */
async function plan(name: string, names: string[]) {
  await husband.saveDish({ name, items: items(names) })
  await husband.addMeal(SUNDAY, SUNDAY, (await find(name)).id)
}
const read = (repo = husband) => readList(repo, TODAY)

describe('同じ物', () => {
  it('豚こま油淋の醤油と、ビビンバチャーハンの鶏ガラが、別の書き方の常備品で「家にある物」になる', async () => {
    await plan('豚こま油淋', ['醤油'])
    await plan('ビビンバチャーハン', ['鶏ガラ'])
    await husband.saveStaple({ name: 'しょうゆ', amount: '', section: 'pantry' })
    const { list, homeList } = await read()
    expect(list).toEqual([])
    expect(homeList).toEqual(['しょうゆ 大さじ1', '鶏がらスープの素 大さじ1'])
  })
  it('組を作る、直す、なくすと相手にも効き、料理とチェックは変わらない', async () => {
    await plan('甲', ['テスト芋', 'テストいも'])
    const dishes = (await husband.load()).dishes
    await husband.setChecked((await read()).listed.find((r) => r.name === 'テスト芋')!.parts, true)
    await husband.saveGroup(['テスト芋', 'テストいも'])
    await expect.poll(async () => (await read(wife)).list).toEqual(['テスト芋 大さじ1✓', 'テスト芋 大さじ1'])
    const group = (await husband.load()).same.groups[0]!
    await wife.saveGroup(['テストいも', 'テスト芋'], group)
    await expect.poll(async () => (await read()).list).toEqual(['テストいも 大さじ1✓', 'テストいも 大さじ1'])
    await expect(husband.saveGroup(['テスト芋', '別'], group)).rejects.toThrow('相手が先に')
    await husband.removeGroup({ names: ['テストいも', 'テスト芋'] })
    expect((await read()).list.sort()).toEqual(['テストいも 大さじ1', 'テスト芋 大さじ1✓'].sort())
    expect((await husband.load()).dishes).toEqual(dishes)
  })
  it('まとめた行のチェック、「家にある」、削除と元に戻すが、両方の書き方に効く', async () => {
    await plan('甲', ['醤油', 'しょうゆ'])
    const rows = async () => (await read()).listed
    await husband.setAtHome((await rows())[0]!.parts, true)
    expect(await read()).toMatchObject({ list: [], homeList: ['しょうゆ 大さじ2'] })
    await husband.setAtHome((await read()).home[0]!.parts, false)
    await husband.setChecked((await rows())[0]!.parts, true)
    expect((await read()).list).toEqual(['しょうゆ 大さじ2✓'])
    const undo = await husband.removeChecked({ parts: (await rows())[0]!.parts, stapleIds: [], extraIds: [] })
    expect((await read()).list).toEqual([])
    await undo()
    expect((await read()).list).toEqual(['しょうゆ 大さじ2✓'])
  })
  it('書き方だけを直した料理のチェックを、外して、付け直せる', async () => {
    await plan('甲', ['醤油'])
    await husband.setChecked((await read()).listed[0]!.parts, true)
    const { id } = await find('甲')
    await husband.saveDish({ id, name: '甲', items: items(['しょうゆ']) })
    expect((await read()).list).toEqual(['しょうゆ 大さじ1✓'])
    await husband.setChecked((await read()).listed[0]!.parts, false)
    expect((await read()).list).toEqual(['しょうゆ 大さじ1'])
    await husband.setChecked((await read()).listed[0]!.parts, true)
    expect((await read()).list).toEqual(['しょうゆ 大さじ1✓'])
  })
  it('2つの書き方のチェックを1行に直した後も、1回で外せて、消した後に元に戻せる', async () => {
    await plan('甲', ['醤油', 'しょうゆ'])
    await husband.setChecked((await read()).listed[0]!.parts, true)
    const { id } = await find('甲')
    await husband.saveDish({ id, name: '甲', items: items(['しょうゆ']) })
    const parts = async () => (await read()).listed[0]!.parts
    const undo = await husband.removeChecked({ parts: await parts(), stapleIds: [], extraIds: [] })
    expect((await read()).list).toEqual([])
    await undo()
    expect((await read()).list).toEqual(['しょうゆ 大さじ1✓'])
    await husband.setChecked(await parts(), false)
    expect((await read()).list).toEqual(['しょうゆ 大さじ1'])
    await husband.setAtHome(await parts(), true)
    expect((await read()).homeList).toEqual(['しょうゆ 大さじ1'])
  })
  it('最初の組を直しても、なくしても、開き直して復活しない', async () => {
    const [soy, sugar] = SEED_SAME.groups
    await husband.removeGroup(soy!)
    await husband.saveGroup(['砂糖', 'お砂糖'], sugar)
    const again = await cloud.open(() => TODAY)
    const { groups } = (await again.load()).same
    expect(groups).toEqual([{ names: ['砂糖', 'お砂糖'] }, ...SEED_SAME.groups.slice(2)])
    again.close()
  })
  it('ほかの組の名前は、まとめると決めたときだけ、組ごと入る', async () => {
    await expect(husband.saveGroup(['テスト', '醤油'])).rejects.toThrow('別の組')
    await husband.saveGroup(['テスト', '醤油'], undefined, true)
    const { groups } = (await husband.load()).same
    expect(groups[0]!.names).toEqual(['テスト', '醤油', 'しょうゆ', 'しょう油', '正油'])
    expect(groups).toHaveLength(SEED_SAME.groups.length)
    await expect(husband.saveGroup(['1つだけ', ' 1つだけ'])).rejects.toThrow('2つ以上')
  })
  it('「同じ？」の答えは2人で共有し、先に答えたほうが残る', async () => {
    await husband.answerQuestion('酒/料理酒', true)
    await expect.poll(async () => (await wife.load()).same.answered).toEqual(['酒/料理酒'])
    await expect(wife.answerQuestion('酒/料理酒', false)).rejects.toThrow('先に答えた')
    expect((await wife.load()).same.groups[0]).toEqual({ names: ['酒', '料理酒'] })
  })
  it('同じ物の常備品と目安は、2つ登録できない', async () => {
    await expect(husband.saveStaple({ name: '玉子', amount: '', section: 'dairy' })).rejects.toThrow('「卵」')
    await expect(husband.saveWeight({ name: '玉葱', unit: '個', grams: 1 })).rejects.toThrow('「玉ねぎ」')
  })
  it('売り場を変えると、同じ物の全部の書き方に効く。変えていなければ相手の変更を戻さない', async () => {
    const sections = async () => {
      const { ingredients, same } = await husband.load()
      const names = namesOf(same.groups, ingredients)
      return ingredients.filter((i) => names.keyOf(i.name) === names.keyOf('しょうゆ')).map((i) => i.section)
    }
    await husband.saveDish({ name: '甲', items: items(['醤油'], 'other') })
    expect(await sections()).toEqual(['other', 'other'])
    await husband.saveDish({ name: '乙', items: items(['しょう油'], 'pantry'), seenSections: { しょうゆ: 'pantry' } })
    expect(await sections()).toEqual(['other', 'other', 'other'])
  })
})
