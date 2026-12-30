import { describe, expect, it } from 'vitest'
import { formatAgo, lastMadeDates, sortByLastMade } from './lastMade'
import type { Dish, Week } from './types'

const week = (startDate: string, rest: Partial<Week>): Week => ({
  id: startDate,
  startDate,
  meals: [],
  createdAt: '',
  updatedAt: '',
  ...rest,
})
const meal = (date: string, dishId: string) => ({ id: `${date}${dishId}`, date, dishId })
const TODAY = '2026-12-30'

describe('前に作った日', () => {
  it('今日より前で、一番新しい日を使う', () => {
    const weeks = [
      week('2026-12-13', { meals: [meal('2026-12-15', 'a'), meal('2026-12-14', 'b')] }),
      week('2026-12-27', { meals: [meal('2026-12-29', 'a'), meal(TODAY, 'b'), meal('2027-01-01', 'c')] }),
    ]
    expect([...lastMadeDates(weeks, TODAY)]).toEqual([['a', '2026-12-29'], ['b', '2026-12-14']])
  })
  it('作り置きは食べた日を数え、作っただけでは数えない', () => {
    const batch = (id: string, dishId: string) => ({ id, dishId, eaten: false, updatedAt: '' })
    const weeks = [
      week('2026-12-13', { batches: [batch('x', 'a'), batch('y', 'b')] }),
      week('2026-12-20', { batchMeals: [{ id: 'm', date: '2026-12-21', batchId: 'x' }] }),
    ]
    expect([...lastMadeDates(weeks, TODAY)]).toEqual([['a', '2026-12-21']])
  })
  it('開始日を変えて、7日間から外れた日の料理も数える', () => {
    const weeks = [week('2026-12-22', { meals: [meal('2026-12-20', 'a')] })]
    expect([...lastMadeDates(weeks, TODAY)]).toEqual([['a', '2026-12-20']])
  })
  it('久しぶりの順に並べ、作ったことがない料理は登録順のまま最後', () => {
    const dishes = ['new1', 'recent', 'new2', 'old'].map((id) => ({ id }) as Dish)
    const last = new Map([['recent', '2026-12-29'], ['old', '2026-11-01']])
    expect(sortByLastMade(dishes, last).map((d) => d.id)).toEqual(['old', 'recent', 'new1', 'new2'])
  })
  it.each([
    ['2026-12-29', '昨日'],
    ['2026-12-28', '2日前'],
    ['2026-12-24', '6日前'],
    ['2026-12-23', '1週間前'],
    ['2026-12-09', '3週間前'],
    ['2026-11-01', '8週間前'],
    ['2026-10-31', '2か月前'],
    ['2025-12-31', '12か月前'],
    ['2025-12-30', '1年前'],
  ])('%s は「%s」', (date, text) => expect(formatAgo(date, TODAY)).toBe(text))
})
