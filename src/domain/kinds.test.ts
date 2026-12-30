import { describe, expect, it } from 'vitest'
import { groupByKind, kindOf } from './kinds'

describe('料理の区分', () => {
  it('付けていない料理は、定番の副菜と汁物だけを名前で決め、残りは主菜にする', () => {
    const names = ['みそ汁', 'ほうれん草のおひたし', 'ポテトサラダ', 'きんぴらごぼう', '冷ややっこ', '肉じゃが', 'constructor']
    expect(names.map((name) => kindOf({ name }))).toEqual([
      'soup', 'side', 'side', 'side', 'side', 'main', 'main',
    ])
  })
  it('付けてあれば、名前より優先する', () => {
    expect(kindOf({ name: 'みそ汁', kind: 'main' })).toBe('main')
  })
  it('主菜、副菜、汁物の順にまとめ、中の並びは変えず、空の区分は出さない', () => {
    const dishes = [{ name: 'みそ汁' }, { name: 'カレー' }, { name: '豚汁', kind: 'soup' as const }, { name: '丼' }]
    expect(groupByKind(dishes).map((g) => [g.label, ...g.dishes.map((d) => d.name)])).toEqual([
      ['主菜', 'カレー', '丼'],
      ['汁物', 'みそ汁', '豚汁'],
    ])
  })
})
