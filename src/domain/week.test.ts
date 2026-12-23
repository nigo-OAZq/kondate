import { describe, expect, it } from 'vitest'
import type { Week } from './types'
import {
  addDays,
  defaultStartDate,
  formatDate,
  hasJustFinished,
  initialWeek,
  isFinished,
  localToday,
  startDateProblem,
  weekDates,
} from './week'

const week = (startDate: string): Week => ({
  id: startDate,
  startDate,
  meals: [],
  createdAt: '',
  updatedAt: '',
})

// 2026-12-27 は日曜
describe('日付', () => {
  it('月と年をまたいで7日分を並べる', () => {
    expect(weekDates('2026-12-27')).toEqual([
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ])
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
  })
  it('今日は端末の時計で決める', () => {
    expect(localToday(new Date(2026, 0, 5, 0, 5))).toBe('2026-01-05')
    expect(localToday(new Date(2026, 0, 5, 23, 55))).toBe('2026-01-05')
  })
  it('曜日を付けて表示する', () => {
    expect(formatDate('2026-12-27')).toBe('12/27(日)')
    expect(formatDate('2027-01-02')).toBe('1/2(土)')
  })
})

describe('新しい週の開始日', () => {
  it.each([
    ['2026-12-26', '2026-12-27'],
    ['2026-12-27', '2026-12-27'],
    ['2026-12-28', '2027-01-03'],
  ])('今日が%sなら%s', (today, expected) => {
    expect(defaultStartDate([], today)).toBe(expected)
  })
  it('埋まっていれば、続きの空いている日になる', () => {
    const weeks = [week('2026-12-27'), week('2027-01-03')]
    expect(defaultStartDate(weeks, '2026-12-26')).toBe('2027-01-10')
    expect(defaultStartDate([week('2026-12-28')], '2026-12-30')).toBe('2027-01-04')
  })
})

describe('終わった週', () => {
  it('最後の日の当日はまだ終わっておらず、翌日に終わる', () => {
    expect(isFinished(week('2026-12-20'), '2026-12-26')).toBe(false)
    expect(isFinished(week('2026-12-20'), '2026-12-27')).toBe(true)
  })
  it('見ている間に終わったかどうかが分かる。前から終わっていた週は違う', () => {
    const w = week('2026-12-20')
    expect(hasJustFinished(w, '2026-12-26', '2026-12-27')).toBe(true)
    expect(hasJustFinished(w, '2026-12-25', '2026-12-26')).toBe(false)
    expect(hasJustFinished(w, '2026-12-27', '2026-12-28')).toBe(false)
  })
  it('最初に見せるのは今の週。なければ先の週。終わった週だけなら無し', () => {
    const weeks = [week('2026-12-13'), week('2026-12-20'), week('2027-01-03')]
    expect(initialWeek(weeks, '2026-12-23')?.id).toBe('2026-12-20')
    expect(initialWeek(weeks, '2026-12-27')?.id).toBe('2027-01-03')
    expect(initialWeek(weeks, '2027-02-01')).toBeUndefined()
  })
})

describe('選べない開始日', () => {
  const weeks = [week('2026-12-27')]
  const today = '2026-12-23'
  it('ほかの週と1日でも重なる日は選べない', () => {
    expect(startDateProblem('2026-12-21', weeks, today)).toContain('重なります')
    expect(startDateProblem('2027-01-02', weeks, today)).toContain('重なります')
    expect(startDateProblem('2026-12-20', weeks, today)).toBeNull()
    expect(startDateProblem('2027-01-03', weeks, today)).toBeNull()
  })
  it('自分自身とは重なってもよい', () => {
    expect(startDateProblem('2026-12-28', weeks, today, '2026-12-27')).toBeNull()
  })
  it('空や、すべて過ぎた7日間は選べない', () => {
    expect(startDateProblem('', [], today)).toBeTruthy()
    expect(startDateProblem('2026-02-31', [], today)).toBeTruthy()
    expect(startDateProblem('2026-12-16', [], today)).toBeTruthy()
    expect(startDateProblem('2026-12-17', [], today)).toBeNull()
  })
})
