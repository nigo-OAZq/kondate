import { describe, expect, it } from 'vitest'
import { SEED_SAME } from '../data/seed'
import { namesOf } from './sameNames'
import { STAPLE_GROUPS, headingFinder, headingLabel, headingsIn } from './stapleHeadings'
import type { NameGroup, SectionId } from './types'

const find = (name: string, section: SectionId = 'pantry', heading?: string, groups: NameGroup[] = SEED_SAME.groups) =>
  headingLabel(headingFinder(namesOf(groups, []).keyOf)({ name, section, heading }))

describe('常備品タブの見出し', () => {
  it('一覧の名前は、全部その分類に入り、2つの分類には入らない', () => {
    for (const { label, names } of STAPLE_GROUPS) for (const name of names) expect(find(name)).toBe(label)
    const all = STAPLE_GROUPS.flatMap((g) => [...g.names])
    expect(new Set(all).size).toBe(all.length)
  })
  it.each([
    ['醤油', '基本の調味料'],
    ['塩コショウ', '基本の調味料'],
    ['鶏ガラ', 'だし・中華'],
    ['カレールウ', 'カレー・シチュー'],
    ['ニンニクチューブ', 'チューブ'],
    ['ﾎﾟﾝ酢', 'たれ・ソース'],
  ])('書き方が違う「%s」も「%s」に入る', (name, label) => expect(find(name)).toBe(label))
  it('一覧にある名前なら、売り場に関係なく分類に入る', () => {
    expect(find('にんにくチューブ', 'produce')).toBe('チューブ')
  })
  it('一覧にない物は売り場の見出しに入る。名前の一部が同じだけでは分類に入れない', () => {
    expect(find('はちみつ')).toBe('その他の調味料・乾物')
    expect(find('塩昆布')).toBe('その他の調味料・乾物')
    expect(find('卵', 'dairy')).toBe('卵・乳製品')
  })
  it('自分で選んだ見出しが先。「売り場と同じ」も選べ、知らない値は自動にする', () => {
    expect(find('はちみつ', 'pantry', 'sauce')).toBe('たれ・ソース')
    expect(find('しょうゆ', 'pantry', 'section')).toBe('その他の調味料・乾物')
    expect(find('しょうゆ', 'pantry', 'unknown')).toBe('基本の調味料')
  })
  it('別の分類の物どうしを「同じ物」にしても、一覧の名前は動かない', () => {
    const groups = [{ names: ['ごま油', 'いりごま'] }]
    expect(find('いりごま', 'pantry', undefined, groups)).toBe('粉・乾物・麺')
    expect(find('ごま油', 'pantry', undefined, groups)).toBe('油')
  })
  it('設定した売り場の順のまま、「調味料・乾物」の位置に分類が並ぶ', () => {
    expect(headingsIn(['frozen', 'pantry', 'meat'])).toEqual([
      'frozen', 'basic', 'sauce', 'stock', 'oil', 'tube', 'dry', 'curry', 'pantry', 'meat',
    ])
  })
})
