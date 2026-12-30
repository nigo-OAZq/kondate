import type { Dish, Week } from './types'
import { batchMealsOf, batchesOf } from './week'

/**
 * 料理ごとの、今日より前で最後に献立に入れた日。作り置きを食べた日も数える。
 * 週の途中で開始日を変えて、7日間から外れた日の料理も数える
 */
export function lastMadeDates(weeks: Week[], today: string): Map<string, string> {
  const dishOfBatch = new Map(weeks.flatMap(batchesOf).map((b) => [b.id, b.dishId]))
  const last = new Map<string, string>()
  for (const week of weeks) {
    const eaten = [
      ...week.meals,
      ...batchMealsOf(week).map((m) => ({ date: m.date, dishId: dishOfBatch.get(m.batchId) })),
    ]
    for (const { date, dishId } of eaten) {
      if (!dishId || date >= today) continue
      if (date > (last.get(dishId) ?? '')) last.set(dishId, date)
    }
  }
  return last
}

/** 久しぶりの順。作ったことがない料理は、登録した順のまま最後に置く */
export function sortByLastMade(dishes: Dish[], last: Map<string, string>): Dish[] {
  const key = (d: Dish) => last.get(d.id) ?? '9999-99-99'
  return [...dishes].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
}

/** 「3週間前」のような言い方にする。date は今日より前の日 */
export function formatAgo(date: string, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000)
  if (days === 1) return '昨日'
  if (days < 7) return `${days}日前`
  if (days < 60) return `${Math.floor(days / 7)}週間前`
  if (days < 365) return `${Math.floor(days / 30)}か月前`
  return `${Math.floor(days / 365)}年前`
}
