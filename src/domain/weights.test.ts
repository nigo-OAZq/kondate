import { describe, expect, it } from 'vitest'
import { convertUnit, parseWeight } from './weights'

const onion = { name: '玉ねぎ', unit: '個', grams: 200 }
const carrot = { name: 'にんじん', unit: '本', grams: 150 }

describe('単位をそろえる', () => {
  it('グラムとキログラムを、目安の数え方に直す', () => {
    expect(convertUnit('g', onion)).toEqual({ unit: '個', rate: 1 / 200, fromGrams: true })
    expect(convertUnit('kg', onion).rate).toBe(5)
    expect(convertUnit('G', carrot).unit).toBe('本')
  })
  it('「玉」「コ」「ケ」は「個」とそろえ、ほかの数え方は混ぜない', () => {
    for (const unit of ['玉', 'コ', 'ケ']) expect(convertUnit(unit, onion).unit).toBe('個')
    expect(convertUnit('個', { ...onion, unit: '玉' }).unit).toBe('玉')
    expect(convertUnit('袋', onion).unit).toBe('袋')
    expect(convertUnit('個', carrot).unit).toBe('個')
  })
  it('目安がない材料は、そのまま', () => {
    expect(convertUnit('玉', undefined)).toEqual({ unit: '玉', rate: 1, fromGrams: false })
    expect(convertUnit('g', undefined).unit).toBe('g')
  })
})

describe('目安の入力', () => {
  it('空白と全角をそろえる', () => {
    expect(parseWeight({ name: ' ﾄﾏﾄ ', unit: ' 個', grams: '１５０' })).toEqual({
      name: 'トマト',
      unit: '個',
      grams: 150,
    })
  })
  it.each([
    ['', '個', '1'],
    ['a', '', '1'],
    ['a', 'g', '1'],
    ['a', '1個', '1'],
    ['a', '個', '0'],
    ['a', '個', ''],
    ['a', '個', '-1'],
    ['a', '個', '100000'],
  ])('名前「%s」、数え方「%s」、重さ「%s」は断る', (name, unit, grams) => {
    expect(parseWeight({ name, unit, grams })).toHaveProperty('error')
  })
})
