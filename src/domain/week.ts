import { kindOf } from './kinds'
import type { Batch, BatchMeal, Candidate, Dish, DishKind, Ingredient, Shopping, Week } from './types'

/** 日付は 'YYYY-MM-DD' の文字列で扱う。文字列のまま前後を比べられる。 */
export const DAYS_IN_WEEK = 7

const pad = (n: number, length = 2) => String(n).padStart(length, '0')
const toUtc = (date: string) => new Date(`${date}T00:00:00Z`)

/** 端末の時計での今日 */
export function localToday(now = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function addDays(date: string, days: number): string {
  const d = toUtc(date)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** 実在する YYYY-MM-DD か。2月31日などは違う */
export function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const d = toUtc(date)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date
}

export function weekDates(startDate: string): string[] {
  return Array.from({ length: DAYS_IN_WEEK }, (_, i) => addDays(startDate, i))
}

export const weekEnd = (startDate: string) => addDays(startDate, DAYS_IN_WEEK - 1)

export function formatDate(date: string): string {
  const d = toUtc(date)
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${'日月火水木金土'[d.getUTCDay()]})`
}

/** 7日間がすべて過ぎた週か。過ぎた週は変更できない。 */
export function isFinished(week: { startDate: string }, today: string): boolean {
  return weekEnd(week.startDate) < today
}

function findOverlap(startDate: string, weeks: Week[], selfId?: string): Week | undefined {
  return weeks.find(
    (w) =>
      w.id !== selfId &&
      w.startDate <= weekEnd(startDate) &&
      startDate <= weekEnd(w.startDate),
  )
}

/** self の開始日を変えると、作る前の週に作り置きを食べることになるか */
function eatsBeforeMade(startDate: string, self: Week, weeks: Week[]): boolean {
  const eats = (eater: Week, maker: Week) =>
    batchMealsOf(eater).some((m) => batchesOf(maker).some((b) => b.id === m.batchId))
  return weeks.some(
    (w) =>
      w.id !== self.id &&
      ((w.startDate < startDate && eats(w, self)) || (startDate < w.startDate && eats(self, w))),
  )
}

/** 開始日にできない理由。問題なければ null */
export function startDateProblem(
  startDate: string,
  weeks: Week[],
  today: string,
  selfId?: string,
): string | null {
  if (!isValidDate(startDate)) return '日付を選んでください'
  if (isFinished({ startDate }, today)) return '7日間がすべて過ぎてしまう日は選べません'
  const other = findOverlap(startDate, weeks, selfId)
  if (other) {
    return `${formatDate(other.startDate)}〜${formatDate(weekEnd(other.startDate))}の献立と日付が重なります`
  }
  const self = weeks.find((w) => w.id === selfId)
  if (self && eatsBeforeMade(startDate, self, weeks)) {
    return '作り置きを食べる週が、作る週より前になってしまいます。先に日付の献立から外してください'
  }
  return null
}

/** 新しい週の開始日。次の日曜（当日が日曜なら当日）で、埋まっていればその週の翌日。 */
export function defaultStartDate(weeks: Week[], today: string): string {
  let start = addDays(today, (7 - toUtc(today).getUTCDay()) % 7)
  for (let other = findOverlap(start, weeks); other; other = findOverlap(start, weeks)) {
    start = addDays(other.startDate, DAYS_IN_WEEK)
  }
  return start
}

/** 最初に見せる週。今日を含む週、なければ一番近い先の週。weeks は開始日順 */
export function initialWeek(weeks: Week[], today: string): Week | undefined {
  return weeks.find((w) => !isFinished(w, today))
}

/** 前に見ていた週が、その後の日付の変わり目で終わったか */
export function hasJustFinished(
  week: { startDate: string },
  previousToday: string,
  today: string,
): boolean {
  return !isFinished(week, previousToday) && isFinished(week, today)
}

/**
 * 人数の設定があったころの献立から、人数を取り除く。今の週と先の週は、登録した分量のまま使う。
 * 終わった週は、当時の量が変わらないように、そのまま返す。
 */
export function dropServings<T extends Pick<Week, 'startDate' | 'meals' | 'snapshot'>>(
  week: T,
  today: string,
): T {
  if (week.snapshot || isFinished(week, today)) return week
  if (week.meals.every((m) => m.servings === undefined)) return week
  return { ...week, meals: week.meals.map(({ servings: _servings, ...meal }) => meal) }
}

/** その週で使う料理と材料。終わった週は、当時の内容が残っていればそれを使う。 */
export function materialsOfWeek(
  week: Week,
  live: { dishes: Dish[]; ingredients: Ingredient[] },
  today: string,
): { dishes: Dish[]; ingredients: Ingredient[] } {
  return isFinished(week, today) && week.snapshot ? week.snapshot : live
}

/** 作り置きに対応する前の週や、まだ保存していない週は、中身が空 */
export const batchesOf = (week: Week | undefined): Batch[] => week?.batches ?? []

export const batchMealsOf = (week: Week | undefined): BatchMeal[] => week?.batchMeals ?? []

export const candidatesOf = (week: Week | undefined): Candidate[] => week?.candidates ?? []

/**
 * 候補を料理ごとにまとめる。同じ料理の中は、もう買った（チェックした）分を先にする。
 * 日付に入れるときは先頭から使い、減らすときは boughtIds を残すと、買った分が無駄にならない
 */
export function groupCandidates(
  week: Week | undefined,
  shopping: Shopping,
): { dishId: string; items: Candidate[]; boughtIds: string[] }[] {
  const isBought = ({ id }: Candidate) =>
    Object.values(shopping.sources[id]?.items ?? {}).some((m) => m.checked || m.bought)
  const all = candidatesOf(week)
  return [...new Set(all.map((c) => c.dishId))].map((dishId) => {
    const items = all.filter((c) => c.dishId === dishId)
    const bought = items.filter(isBought)
    return {
      dishId,
      items: [...bought, ...items.filter((c) => !isBought(c))],
      boughtIds: bought.map((c) => c.id),
    }
  })
}

/** その週の献立か作り置き、候補で使っているか */
export const usesDish = (week: Week, dishId: string): boolean =>
  week.meals.some((m) => m.dishId === dishId) ||
  batchesOf(week).some((b) => b.dishId === dishId) ||
  candidatesOf(week).some((c) => c.dishId === dishId)

/** 今の週か先の週で使っているか */
export function isPlanned(dishId: string, weeks: Week[], today: string): boolean {
  return weeks.some((w) => !isFinished(w, today) && usesDish(w, dishId))
}

/** 作り置きを、作った週と料理名も合わせて見せるための形 */
export interface MadeBatch extends Batch {
  /** 作った週 */
  weekId: string
  weekStart: string
  name: string
  kind: DishKind
}

/** 全部の週の作り置き。weeks は開始日順で、結果も古い順。料理名は作った週の内容から取る */
export function allBatches(
  weeks: Week[],
  live: { dishes: Dish[]; ingredients: Ingredient[] },
  today: string,
): MadeBatch[] {
  return weeks.flatMap((week) => {
    const { dishes } = materialsOfWeek(week, live, today)
    return batchesOf(week).map((b) => {
      const dish = dishes.find((d) => d.id === b.dishId)
      return {
        ...b,
        weekId: week.id,
        weekStart: week.startDate,
        name: dish?.name ?? '',
        kind: dish ? kindOf(dish) : 'main',
      }
    })
  })
}

/** startDate の週から見た「残ってる作り置き」。前の週に作って、まだ食べきっていない分 */
export const leftoversAt = (startDate: string, batches: MadeBatch[]): MadeBatch[] =>
  batches.filter((b) => b.weekStart < startDate && !b.eaten)
