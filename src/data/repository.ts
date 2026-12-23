import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { normalizeText } from '../domain/dishForm'
import { newId } from '../domain/id'
import type { Dish, DishDraft, Ingredient, Meal, Week } from '../domain/types'
import {
  DEFAULT_SERVINGS,
  MAX_SERVINGS,
  isFinished,
  localToday,
  startDateProblem,
  weekDates,
} from '../domain/week'
import { SEED_DISHES, SEED_SECTIONS } from './seed'

export interface Data {
  dishes: Dish[]
  ingredients: Ingredient[]
  /** 開始日順 */
  weeks: Week[]
}

/** そのまま画面に出せる理由を持つエラー */
export class PlanError extends Error {}

/**
 * データの読み書きの窓口。画面はこれだけを使い、IndexedDBを直接触らない。
 * 将来、共有用の保存先に差し替えるときは、この形に合わせて作る。
 */
export interface Repository {
  load(): Promise<Data>
  saveDish(draft: DishDraft): Promise<void>
  /** 今の週と先の週の献立からも外す */
  deleteDish(id: string): Promise<void>
  /** 献立に料理を足す。その開始日の週がなければ作る。週のIDを返す */
  addMeal(startDate: string, date: string, dishId: string): Promise<string>
  removeMeal(weekId: string, mealId: string): Promise<void>
  changeServings(weekId: string, mealId: string, delta: number): Promise<void>
  changeStartDate(weekId: string, startDate: string): Promise<void>
  close(): void
}

interface Schema extends DBSchema {
  dishes: { key: string; value: Dish }
  ingredients: { key: string; value: Ingredient }
  weeks: { key: string; value: Week }
}

const STORES = ['dishes', 'ingredients', 'weeks'] as const

function buildSeed(now: number): { dishes: Dish[]; ingredients: Ingredient[] } {
  const updatedAt = new Date(now).toISOString()
  const ingredients = Object.entries(SEED_SECTIONS).map(([name, section]) => ({
    id: newId(),
    name,
    section,
    updatedAt,
  }))
  const idByName = new Map(ingredients.map((i) => [i.name, i.id]))
  const dishes = SEED_DISHES.map((dish, index): Dish => ({
    id: newId(),
    name: dish.name,
    servings: 2,
    items: dish.items.map((item) => {
      const ingredientId = idByName.get(item[0])
      if (!ingredientId) throw new Error(`売り場が未定義の材料: ${item[0]}`)
      return {
        id: newId(),
        ingredientId,
        quantity:
          item.length === 3
            ? { kind: 'number', value: item[1], unit: item[2] }
            : { kind: 'text', text: item[1] },
      }
    }),
    // 並び順を保つため、1ミリ秒ずつずらす。直後に追加した料理より必ず前になるよう、過去側にずらす
    createdAt: new Date(now - SEED_DISHES.length + index).toISOString(),
    updatedAt,
  }))
  return { dishes, ingredients }
}

/** 変更の前後を1つの処理の中で扱うための、読み込み済みのデータ */
interface Working {
  dishes: Map<string, Dish>
  ingredients: Map<string, Ingredient>
  weeks: Map<string, Week>
}

/**
 * 終わった週に、当時の料理と材料を書き残す。
 * 料理を変える直前に呼ぶので、週が終わってから変えていない今の内容が、当時の内容になる。
 */
function freezeFinishedWeeks({ dishes, ingredients, weeks }: Working, today: string) {
  for (const week of weeks.values()) {
    if (week.snapshot || !isFinished(week, today)) continue
    const dishIds = new Set(week.meals.map((m) => m.dishId))
    const usedDishes = [...dishes.values()].filter((d) => dishIds.has(d.id))
    const ingredientIds = new Set(usedDishes.flatMap((d) => d.items.map((i) => i.ingredientId)))
    weeks.set(week.id, {
      ...week,
      snapshot: {
        dishes: usedDishes,
        ingredients: [...ingredients.values()].filter((i) => ingredientIds.has(i.id)),
      },
    })
  }
}

export async function openRepository(
  dbName = 'kondate',
  getToday: () => string = localToday,
): Promise<Repository> {
  const db: IDBPDatabase<Schema> = await openDB<Schema>(dbName, 2, {
    upgrade(database, oldVersion, _newVersion, tx) {
      // データベースを初めて作るときだけ動く。だから消した定番は復活しない
      if (oldVersion < 1) {
        database.createObjectStore('dishes', { keyPath: 'id' })
        database.createObjectStore('ingredients', { keyPath: 'id' })
        const seed = buildSeed(Date.now())
        for (const i of seed.ingredients) void tx.objectStore('ingredients').put(i)
        for (const d of seed.dishes) void tx.objectStore('dishes').put(d)
      }
      if (oldVersion < 2) database.createObjectStore('weeks', { keyPath: 'id' })
    },
    // 別のタブの新しい版が更新できるように、道を空ける
    blocking() {
      db.close()
    },
  })

  /** 全データを読み、work で書き換えた分だけ保存する。途中で失敗したら、全部なかったことにする */
  async function write<T>(work: (data: Working) => T): Promise<T> {
    const tx = db.transaction(STORES, 'readwrite')
    const [dishes, ingredients, weeks] = await Promise.all([
      tx.objectStore('dishes').getAll(),
      tx.objectStore('ingredients').getAll(),
      tx.objectStore('weeks').getAll(),
    ])
    const before: Working = {
      dishes: new Map(dishes.map((d) => [d.id, d])),
      ingredients: new Map(ingredients.map((i) => [i.id, i])),
      weeks: new Map(weeks.map((w) => [w.id, w])),
    }
    const after: Working = {
      dishes: new Map(before.dishes),
      ingredients: new Map(before.ingredients),
      weeks: new Map(before.weeks),
    }

    let result: T
    try {
      result = work(after)
    } catch (error) {
      tx.abort()
      await tx.done.catch(() => {})
      throw error
    }

    const pending: Promise<unknown>[] = []
    for (const [id, dish] of after.dishes) {
      if (before.dishes.get(id) !== dish) pending.push(tx.objectStore('dishes').put(dish))
    }
    for (const [id, ingredient] of after.ingredients) {
      if (before.ingredients.get(id) !== ingredient) {
        pending.push(tx.objectStore('ingredients').put(ingredient))
      }
    }
    for (const [id, week] of after.weeks) {
      if (before.weeks.get(id) !== week) pending.push(tx.objectStore('weeks').put(week))
    }
    for (const name of STORES) {
      for (const id of before[name].keys()) {
        if (!after[name].has(id)) pending.push(tx.objectStore(name).delete(id))
      }
    }
    await Promise.all([...pending, tx.done])
    return result
  }

  /** 料理を変える。終わった週を先に書き残し、使わなくなった材料は後で消す */
  function writeDishes(work: (data: Working) => void): Promise<void> {
    return write((data) => {
      freezeFinishedWeeks(data, getToday())
      work(data)
      // 打ち間違いが候補に残り続けないように、どの料理も使わなくなった材料は消す
      const used = new Set(
        [...data.dishes.values()].flatMap((d) => d.items.map((i) => i.ingredientId)),
      )
      for (const id of [...data.ingredients.keys()]) {
        if (!used.has(id)) data.ingredients.delete(id)
      }
    })
  }

  /** 週を変える。終わった週は変えられない */
  function writeWeek(weekId: string, change: (week: Week, all: Week[]) => Week): Promise<void> {
    return write(({ weeks }) => {
      const week = weeks.get(weekId)
      if (!week) throw new PlanError('この週は見つかりませんでした')
      if (isFinished(week, getToday())) throw new PlanError('終わった週は変更できません')
      weeks.set(weekId, {
        ...change(week, [...weeks.values()]),
        updatedAt: new Date().toISOString(),
      })
    })
  }

  return {
    async load() {
      const tx = db.transaction(STORES)
      const [dishes, ingredients, weeks] = await Promise.all([
        tx.objectStore('dishes').getAll(),
        tx.objectStore('ingredients').getAll(),
        tx.objectStore('weeks').getAll(),
      ])
      dishes.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
      weeks.sort((a, b) => (a.startDate < b.startDate ? -1 : 1))
      return { dishes, ingredients, weeks }
    },

    saveDish(draft) {
      return writeDishes(({ dishes, ingredients }) => {
        const now = new Date().toISOString()
        const byName = new Map([...ingredients.values()].map((i) => [i.name, i]))
        const items = draft.items.map((item) => {
          const name = normalizeText(item.name)
          let ingredient = byName.get(name)
          if (!ingredient || ingredient.section !== item.section) {
            ingredient = {
              id: ingredient?.id ?? newId(),
              name,
              section: item.section,
              updatedAt: now,
            }
            byName.set(name, ingredient)
            ingredients.set(ingredient.id, ingredient)
          }
          return { id: newId(), ingredientId: ingredient.id, quantity: item.quantity }
        })
        const id = draft.id ?? newId()
        dishes.set(id, {
          id,
          name: draft.name,
          servings: draft.servings,
          items,
          createdAt: dishes.get(id)?.createdAt ?? now,
          updatedAt: now,
        })
      })
    },

    deleteDish(id) {
      return writeDishes(({ dishes, weeks }) => {
        dishes.delete(id)
        const today = getToday()
        for (const week of [...weeks.values()]) {
          if (isFinished(week, today) || !week.meals.some((m) => m.dishId === id)) continue
          weeks.set(week.id, {
            ...week,
            meals: week.meals.filter((m) => m.dishId !== id),
            updatedAt: new Date().toISOString(),
          })
        }
      })
    },

    addMeal(startDate, date, dishId) {
      return write(({ dishes, weeks }) => {
        if (!dishes.has(dishId)) throw new PlanError('この料理は削除されています')
        if (!weekDates(startDate).includes(date)) {
          throw new PlanError('この日は、今の7日間に入っていません。閉じて選び直してください')
        }
        const today = getToday()
        const now = new Date().toISOString()
        const all = [...weeks.values()]
        let week = all.find((w) => w.startDate === startDate)
        if (!week) {
          const problem = startDateProblem(startDate, all, today)
          if (problem) throw new PlanError(problem)
          week = { id: newId(), startDate, meals: [], createdAt: now, updatedAt: now }
        }
        if (isFinished(week, today)) throw new PlanError('終わった週は変更できません')
        // 同じ日に同じ料理は1つだけ。量は人数で変える
        if (!week.meals.some((m) => m.date === date && m.dishId === dishId)) {
          const meal: Meal = { id: newId(), date, dishId, servings: DEFAULT_SERVINGS }
          week = { ...week, meals: [...week.meals, meal], updatedAt: now }
        }
        weeks.set(week.id, week)
        return week.id
      })
    },

    removeMeal(weekId, mealId) {
      return writeWeek(weekId, (week) => ({
        ...week,
        meals: week.meals.filter((m) => m.id !== mealId),
      }))
    },

    changeServings(weekId, mealId, delta) {
      return writeWeek(weekId, (week) => ({
        ...week,
        meals: week.meals.map((m) =>
          m.id === mealId
            ? { ...m, servings: Math.min(MAX_SERVINGS, Math.max(1, m.servings + delta)) }
            : m,
        ),
      }))
    },

    changeStartDate(weekId, startDate) {
      return writeWeek(weekId, (week, all) => {
        const problem = startDateProblem(startDate, all, getToday(), weekId)
        if (problem) throw new PlanError(problem)
        return { ...week, startDate }
      })
    },

    close() {
      db.close()
    },
  }
}
