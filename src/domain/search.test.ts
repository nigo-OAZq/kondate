import { describe, expect, it } from 'vitest'
import { SEED_SAME } from '../data/seed'
import { searcher, wordsOf } from './search'
import type { Dish } from './types'

const finds = (query: string, ...words: string[]) => searcher(query, SEED_SAME.groups)(words)

describe('検索', () => {
  it('料理名か、使っている材料の名前で見つかる', () => {
    const dish = { name: '焼きそば', items: [{ ingredientId: 'a' }] } as Dish
    const material = (id: string, name: string) => ({ id, name, section: 'meat' as const, updatedAt: '' })
    const words = wordsOf(dish, [material('a', '豚こま肉'), material('b', '鶏もも肉')])
    expect(['豚', 'そば', '鶏'].map((q) => finds(q, ...words))).toEqual([true, true, false])
  })
  it('かな、全角・半角、大文字・小文字の違いは気にしない', () => {
    expect(finds('ﾊﾑ', 'はむ')).toBe(true)
    expect(finds('かれー', 'カレーライス')).toBe(true)
    expect(finds('ｂｂｑ', 'BBQソース')).toBe(true)
  })
  it('同じ物の別の書き方でも、途中まででも、料理名の中でも見つかる', () => {
    expect(finds('醤油', 'しょうゆ')).toBe(true)
    expect(finds('醤', 'しょうゆ')).toBe(true)
    expect(finds('醤油', 'しょうゆラーメン')).toBe(true)
    expect(finds('しょうゆ', '塩')).toBe(false)
  })
  it('ツナやシーチキンで、小松菜は出ない', () => {
    expect(finds('シーチキン', 'ツナ缶')).toBe(true)
    expect(['シーチキン', 'ツナ', 'ツナ缶'].map((q) => finds(q, '小松菜'))).toEqual([false, false, false])
    expect(finds('ミンチ', '豚ひき肉')).toBe(true)
  })
  it('空白で区切ると、全部に当てはまる物だけ', () => {
    expect(finds('豚　キャベツ', '焼きそば', '豚こま肉', 'キャベツ')).toBe(true)
    expect(finds('豚 キャベツ', 'カレーライス', '豚こま肉')).toBe(false)
  })
  it('何も入れていないか、空白だけなら、全部当てはまる', () => {
    expect([finds('', '塩'), finds(' 　', '塩')]).toEqual([true, true])
  })
})
