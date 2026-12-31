import { describe, expect, it } from 'vitest'
import { SEED_SAME, SEED_SECTIONS, SEED_STAPLES } from '../data/seed'
import { answer, foldKana, namesOf, questionsOf } from './sameNames'
import type { SameNames } from './types'

const asked = (same: SameNames, names: string[]) => questionsOf(same, names).map((q) => q.id)

describe('最初から同じ物にしておく組', () => {
  const { groups } = SEED_SAME
  const { keyOf } = namesOf(groups, [])
  it('1つの名前は、1つの組にだけ入る', () => {
    const folded = groups.flatMap((g) => [...new Set(g.names.map(foldKana))])
    expect(new Set(folded).size).toBe(folded.length)
  })
  it.each([
    ['醤油', 'しょうゆ'],
    ['鶏ガラ', '鶏がらスープの素'],
    ['塩コショウ', '塩胡椒'],
    ['豚こま切れ肉', '豚こま'],
    ['ｼﾞｬｶﾞｲﾓ', 'じゃが芋'],
  ])('「%s」と「%s」は同じ物', (a, b) => expect(keyOf(a)).toBe(keyOf(b)))
  it.each([
    ['こしょう', '黒こしょう'],
    ['こしょう', '塩こしょう'],
    ['酒', '料理酒'],
    ['ねぎ', '玉ねぎ'],
    ['豚ひき肉', '合いびき肉'],
  ])('「%s」と「%s」は別の物', (a, b) => expect(keyOf(a)).not.toBe(keyOf(b)))
  it('最初の料理の材料どうしと、常備品どうしは、1つにまとまらない', () => {
    for (const names of [Object.keys(SEED_SECTIONS), SEED_STAPLES.map((s) => s.name)]) {
      expect(new Set(names.map(keyOf)).size).toBe(names.length)
    }
  })
})

describe('「同じ？」', () => {
  it('両方が登録されているときだけ、登録した書き方で聞く', () => {
    expect(questionsOf(SEED_SAME, ['酒', '塩'])).toEqual([])
    expect(questionsOf(SEED_SAME, ['酒', '料理酒'])).toEqual([{ id: '酒/料理酒', names: ['酒', '料理酒'] }])
    expect(questionsOf(SEED_SAME, ['ネギ', '長葱'])[0]!.names).toEqual(['ネギ', '長葱'])
  })
  it('こしょうと黒こしょうは聞かない。テーブルコショウは、こしょうとだけ聞く', () => {
    expect(asked(SEED_SAME, ['こしょう', '黒胡椒', '塩こしょう', 'テーブルコショウ'])).toEqual(['こしょう/テーブルコショウ'])
  })
  it('答えたら、もう聞かない。「別の物」なら組は変わらない', () => {
    const next = answer(SEED_SAME, '酒/料理酒', false)!
    expect(next.groups).toEqual(SEED_SAME.groups)
    expect(asked(next, ['酒', '料理酒'])).toEqual([])
    expect(answer(next, '酒/料理酒', true)).toBeUndefined()
  })
  it('「同じ物」と答えても、今の代表は変わらない', () => {
    const groups = [{ names: ['味醂', 'みりん'] }]
    expect(answer({ groups, answered: [] }, 'みりん/みりん風調味料', true)!.groups).toEqual([
      { names: ['味醂', 'みりん', 'みりん風調味料'] },
    ])
  })
  it('ねぎを長ねぎと同じにしたら、青ねぎとは聞かず、つながらない', () => {
    const names = ['ねぎ', '長ねぎ', '青ねぎ']
    expect(asked(SEED_SAME, names)).toEqual(['ねぎ/長ねぎ', 'ねぎ/青ねぎ'])
    const next = answer(SEED_SAME, 'ねぎ/長ねぎ', true)!
    const { keyOf } = namesOf(next.groups, [])
    expect(keyOf('ねぎ')).toBe(keyOf('白ねぎ'))
    expect(asked(next, names)).toEqual([])
    expect(answer(next, 'ねぎ/青ねぎ', true)).toBeUndefined()
    expect(asked(answer(SEED_SAME, 'ねぎ/長ねぎ', false)!, names)).toEqual(['ねぎ/青ねぎ'])
  })
})
