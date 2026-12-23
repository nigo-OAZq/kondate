import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { normalizeText } from '../domain/dishForm'
import type { Dish, DishDraft, Ingredient } from '../domain/types'
import { SEED_DISHES, SEED_SECTIONS } from './seed'

/**
 * データの読み書きの窓口。画面はこれだけを使い、IndexedDBを直接触らない。
 * 将来、共有用の保存先に差し替えるときは、この形に合わせて作る。
 */
export interface Repository {
  load(): Promise<{ dishes: Dish[]; ingredients: Ingredient[] }>
  saveDish(draft: DishDraft): Promise<void>
  deleteDish(id: string): Promise<void>
  close(): void
}

interface Schema extends DBSchema {
  dishes: { key: string; value: Dish }
  ingredients: { key: string; value: Ingredient }
}

function buildSeed(now: number): { dishes: Dish[]; ingredients: Ingredient[] } {
  const updatedAt = new Date(now).toISOString()
  const ingredients = Object.entries(SEED_SECTIONS).map(([name, section]) => ({
    id: crypto.randomUUID(),
    name,
    section,
    updatedAt,
  }))
  const idByName = new Map(ingredients.map((i) => [i.name, i.id]))
  const dishes = SEED_DISHES.map((dish, index): Dish => ({
    id: crypto.randomUUID(),
    name: dish.name,
    servings: 2,
    items: dish.items.map((item) => {
      const ingredientId = idByName.get(item[0])
      if (!ingredientId) throw new Error(`売り場が未定義の材料: ${item[0]}`)
      return {
        id: crypto.randomUUID(),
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

export async function openRepository(dbName = 'kondate'): Promise<Repository> {
  const db: IDBPDatabase<Schema> = await openDB<Schema>(dbName, 1, {
    // データベースを初めて作るときだけ動く。だから消した定番は復活しない
    upgrade(database, _oldVersion, _newVersion, tx) {
      database.createObjectStore('dishes', { keyPath: 'id' })
      database.createObjectStore('ingredients', { keyPath: 'id' })
      const seed = buildSeed(Date.now())
      for (const i of seed.ingredients) void tx.objectStore('ingredients').put(i)
      for (const d of seed.dishes) void tx.objectStore('dishes').put(d)
    },
    // 別のタブの新しい版が更新できるように、道を空ける
    blocking() {
      db.close()
    },
  })

  /** 途中で失敗したら、全部なかったことにする */
  async function write(
    work: (stores: {
      dishes: Dish[]
      ingredients: Ingredient[]
      putDish(dish: Dish): void
      removeDish(id: string): void
      putIngredient(ingredient: Ingredient): void
    }) => void,
  ): Promise<void> {
    const tx = db.transaction(['dishes', 'ingredients'], 'readwrite')
    const dishStore = tx.objectStore('dishes')
    const ingredientStore = tx.objectStore('ingredients')
    const dishes = new Map((await dishStore.getAll()).map((d) => [d.id, d]))
    const ingredients = new Map((await ingredientStore.getAll()).map((i) => [i.id, i]))
    const pending: Promise<unknown>[] = []

    work({
      dishes: [...dishes.values()],
      ingredients: [...ingredients.values()],
      putDish(dish) {
        dishes.set(dish.id, dish)
        pending.push(dishStore.put(dish))
      },
      removeDish(id) {
        dishes.delete(id)
        pending.push(dishStore.delete(id))
      },
      putIngredient(ingredient) {
        ingredients.set(ingredient.id, ingredient)
        pending.push(ingredientStore.put(ingredient))
      },
    })

    // どの料理も使わなくなった材料は消す。打ち間違いが候補に残り続けないように
    const used = new Set([...dishes.values()].flatMap((d) => d.items.map((i) => i.ingredientId)))
    for (const id of ingredients.keys()) {
      if (!used.has(id)) pending.push(ingredientStore.delete(id))
    }
    await Promise.all([...pending, tx.done])
  }

  return {
    async load() {
      const tx = db.transaction(['dishes', 'ingredients'])
      const [dishes, ingredients] = await Promise.all([
        tx.objectStore('dishes').getAll(),
        tx.objectStore('ingredients').getAll(),
      ])
      dishes.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
      return { dishes, ingredients }
    },

    saveDish(draft) {
      return write(({ dishes, ingredients, putDish, putIngredient }) => {
        const now = new Date().toISOString()
        const byName = new Map(ingredients.map((i) => [i.name, i]))
        const items = draft.items.map((item) => {
          const name = normalizeText(item.name)
          let ingredient = byName.get(name)
          if (!ingredient || ingredient.section !== item.section) {
            ingredient = {
              id: ingredient?.id ?? crypto.randomUUID(),
              name,
              section: item.section,
              updatedAt: now,
            }
            byName.set(name, ingredient)
            putIngredient(ingredient)
          }
          return {
            id: crypto.randomUUID(),
            ingredientId: ingredient.id,
            quantity: item.quantity,
          }
        })
        const existing = dishes.find((d) => d.id === draft.id)
        putDish({
          id: draft.id ?? crypto.randomUUID(),
          name: draft.name,
          servings: draft.servings,
          items,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        })
      })
    },

    deleteDish(id) {
      return write(({ removeDish }) => removeDish(id))
    },

    close() {
      db.close()
    },
  }
}
