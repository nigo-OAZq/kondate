import {
  collection,
  deleteField,
  doc,
  getDocFromCache,
  getDocFromServer,
  getDocsFromCache,
  getDocsFromServer,
  onSnapshot,
  runTransaction,
  setDoc,
  type DocumentReference,
  type Firestore,
  type FirestoreError,
  type Transaction,
} from 'firebase/firestore'
import { normalizeText } from '../domain/dishForm'
import { newId } from '../domain/id'
import {
  completeSectionOrder,
  moveInOrder,
  type ShoppingLine,
} from '../domain/shopping'
import type {
  AllData,
  Batch,
  Check,
  Dish,
  DishDraft,
  ExtraItem,
  Ingredient,
  Meal,
  SectionId,
  Setting,
  Week,
} from '../domain/types'
import {
  DEFAULT_SERVINGS,
  MAX_SERVINGS,
  batchMealsOf,
  batchesOf,
  isFinished,
  localToday,
  startDateProblem,
  usesDish,
  weekDates,
} from '../domain/week'
import { localLastWeek, type LastWeek } from './lastWeek'
import { SEED_DISHES, SEED_SECTIONS } from './seed'
import { checkKey, fromShoppingDoc, homeKey, toShoppingDoc, type ShoppingDoc } from './shoppingDoc'

export interface Data {
  dishes: Dish[]
  ingredients: Ingredient[]
  /** 開始日順 */
  weeks: Week[]
  sectionOrder: SectionId[]
  /** 最後に見ていた週。もう終わっていれば undefined */
  lastWeekId: string | undefined
}

/** そのまま画面に出せる理由を持つエラー */
export class PlanError extends Error {}

/**
 * データの読み書きの窓口。画面はこれだけを使い、Firestoreを直接触らない。
 */
export interface Repository {
  load(): Promise<Data>
  saveDish(draft: DishDraft): Promise<void>
  /** 今の週と先の週の献立と作り置き枠からも外す */
  deleteDish(id: string): Promise<void>
  /** 献立に料理を足す。その開始日の週がなければ作る。週のIDを返す */
  addMeal(startDate: string, date: string, dishId: string): Promise<string>
  removeMeal(weekId: string, mealId: string): Promise<void>
  changeServings(weekId: string, mealId: string, delta: number): Promise<void>
  /** 作り置き枠に料理を足す。その開始日の週がなければ作る。週のIDを返す */
  addBatch(startDate: string, dishId: string): Promise<string>
  /** 献立に入れた分も一緒に外す */
  removeBatch(weekId: string, batchId: string): Promise<void>
  /** 作り置きを食べる日を献立に足す。その開始日の週がなければ作る。週のIDを返す */
  addBatchMeal(startDate: string, date: string, batchId: string): Promise<string>
  removeBatchMeal(weekId: string, batchMealId: string): Promise<void>
  /** 作り置きを「食べきった」にする、または戻す。weekId は作った週。終わった週でもできる */
  setEaten(weekId: string, batchId: string, eaten: boolean): Promise<void>
  changeStartDate(weekId: string, startDate: string): Promise<void>
  /** line は画面に出ている行。そのときの量も一緒に覚える */
  setChecked(weekId: string, line: ShoppingLine, checked: boolean): Promise<void>
  setAtHome(weekId: string, name: string, atHome: boolean): Promise<void>
  /** 手で足す。その開始日の週がなければ作る。週のIDを返す */
  addExtra(
    startDate: string,
    item: Pick<ExtraItem, 'name' | 'amount' | 'section'>,
  ): Promise<string>
  setExtraChecked(weekId: string, extraId: string, checked: boolean): Promise<void>
  removeExtra(weekId: string, extraId: string): Promise<void>
  moveSection(id: SectionId, step: -1 | 1): Promise<void>
  /** 最後に見ていた週として覚える。終わった週なら何もしない */
  rememberWeek(weekId: string): Promise<void>
  exportAll(): Promise<AllData>
  /** 今のデータを全部消して置き換える。途中で失敗したら元のまま */
  replaceAll(data: AllData): Promise<void>
  /** 相手の変更が届いたときなど、読み直しが要るたびに呼ばれる。戻り値でやめる */
  subscribe(listener: () => void): () => void
  /** まだ相手に届いていない変更があるか */
  hasUnsent(): boolean
  close(): void
}

/** 週の一覧。終わって書き残した週は、普段は中身を読まなくてよい */
interface WeekEntry {
  id: string
  startDate: string
  frozen: boolean
}

/**
 * 料理、材料、週の一覧を1つにまとめた文書。
 * 献立などの変更は必ずこれを読んでから書くので、2人が同時に変えても、
 * 週の重なりや材料の重複が起きない。
 */
interface Catalog {
  dishes: Dish[]
  ingredients: Ingredient[]
  weeks: WeekEntry[]
  sectionOrder?: { order: SectionId[]; updatedAt: string }
}

/** 献立の文書。買い物リストの印は、圏外でも変えるので別の文書に分ける */
type WeekDoc = Omit<Week, 'shopping'>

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
    const usedDishes = [...dishes.values()].filter((d) => usesDish(week, d.id))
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

/** 作らないことにした作り置きを、どの週の献立からも外す */
function dropBatchMeals(weeks: Map<string, Week>, batchIds: Set<string>) {
  for (const week of [...weeks.values()]) {
    if (!batchMealsOf(week).some((m) => batchIds.has(m.batchId))) continue
    weeks.set(week.id, {
      ...week,
      batchMeals: batchMealsOf(week).filter((m) => !batchIds.has(m.batchId)),
      updatedAt: new Date().toISOString(),
    })
  }
}

/** Firestoreは undefined を保存できないので、項目ごと取り除く */
const clean = <T extends object>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const entryOf = (week: WeekDoc): WeekEntry => ({
  id: week.id,
  startDate: week.startDate,
  frozen: !!week.snapshot,
})

/** 中身を読んでいない、終わった週の代わり。日付の重なりを調べるためだけに使う */
const placeholder = ({ id, startDate }: WeekEntry): Week => ({
  id,
  startDate,
  meals: [],
  snapshot: { dishes: [], ingredients: [] },
  createdAt: '',
  updatedAt: '',
})

export interface Options {
  getToday?: () => string
  lastWeek?: LastWeek
  /** 使っている途中で、共有データを読めなくなったとき（許可を外されたなど） */
  onLost?: (error: FirestoreError) => void
}

/**
 * 共有データを開く。端末に控えがそろっていれば、圏外でもすぐに開く。
 * 控えがなければ、電波が届いて全部読み終わるまで待つ。
 */
export async function openRepository(
  db: Firestore,
  { getToday = localToday, lastWeek = localLastWeek, onLost }: Options = {},
): Promise<Repository> {
  const catalogRef = doc(db, 'shared', 'catalog') as DocumentReference<Catalog, Catalog>
  const weekRef = (id: string) => doc(db, 'weeks', id) as DocumentReference<WeekDoc, WeekDoc>
  const shoppingRef = (id: string) => doc(db, 'shopping', id)
  const listeners = new Set<() => void>()
  // 送信中の数だけだと、前に閉じたときの送り残しが分からないので、控えの状態も見る
  let sending = 0
  let unsent = false

  // 控えを新しく保つために、開いている間ずっと受け取り続ける
  const stops: (() => void)[] = []
  const close = () => {
    for (const stop of stops) stop()
    listeners.clear()
  }
  await new Promise<void>((resolve, reject) => {
    let ready = false
    let catalog: Catalog | undefined
    // 前に開いたときの控えがあるか。初めての端末では、印が届く前に開かないように全部待つ
    let hasCopy = false
    let weekIds = new Set<string>()
    const synced = { catalog: false, weeks: false, shopping: false }

    const update = () => {
      if (!ready) {
        const cached = hasCopy && catalog?.weeks.every((w) => weekIds.has(w.id))
        const complete = synced.catalog && synced.weeks && synced.shopping
        if (!catalog || !(cached || complete)) return
        ready = true
        resolve()
      }
      for (const listener of listeners) listener()
    }
    const fail = (error: FirestoreError) => {
      close()
      if (ready) onLost?.(error)
      else reject(error)
    }
    const options = { includeMetadataChanges: true }
    stops.push(
      onSnapshot(
        catalogRef,
        options,
        (snapshot) => {
          catalog = snapshot.data()
          synced.catalog ||= !snapshot.metadata.fromCache
          hasCopy ||= !!catalog && !synced.catalog
          // まだ誰も使っていなければ、定番の料理を入れて始める
          if (!catalog && !snapshot.metadata.fromCache) createCatalog().catch(fail)
          update()
        },
        fail,
      ),
      onSnapshot(
        collection(db, 'weeks'),
        options,
        (snapshot) => {
          weekIds = new Set(snapshot.docs.map((d) => d.id))
          synced.weeks ||= !snapshot.metadata.fromCache
          update()
        },
        fail,
      ),
      onSnapshot(
        collection(db, 'shopping'),
        options,
        (snapshot) => {
          unsent = snapshot.metadata.hasPendingWrites
          synced.shopping ||= !snapshot.metadata.fromCache
          update()
        },
        fail,
      ),
    )
  })

  /** 2人が同時に始めても、先に作ったほうだけが残る */
  function createCatalog(): Promise<void> {
    return runTransaction(db, async (tx) => {
      if ((await tx.get(catalogRef)).exists()) return
      tx.set(catalogRef, clean({ ...buildSeed(Date.now()), weeks: [] }))
    })
  }

  async function readCatalog(): Promise<Catalog> {
    const catalog = (await getDocFromCache(catalogRef)).data()
    if (!catalog) throw new Error('共有データがありません')
    return catalog
  }

  /** 端末の控えから、開始日順に全部の週を読む */
  async function readWeeks(): Promise<Week[]> {
    const [weeks, shopping] = await Promise.all([
      getDocsFromCache(collection(db, 'weeks')),
      getDocsFromCache(collection(db, 'shopping')),
    ])
    const marks = new Map(shopping.docs.map((d) => [d.id, d.data() as ShoppingDoc]))
    return weeks.docs
      .map((d): Week => {
        const week = d.data() as WeekDoc
        const mark = marks.get(week.id)
        return mark ? { ...week, shopping: fromShoppingDoc(mark) } : week
      })
      .sort((a, b) => (a.startDate < b.startDate ? -1 : 1))
  }

  // 手で足した物の並び順。同じ瞬間に足しても、足した順に並ぶようにする
  let lastOrder = 0
  const nextOrder = () => (lastOrder = Math.max(Date.now(), lastOrder + 1))

  // 続けて押した操作が自分同士でぶつからないように、1つずつ順番に送る
  let queue: Promise<unknown> = Promise.resolve()

  /**
   * 最新の共有データを読んで書き換える。途中で相手が変えていたら、最初からやり直す。
   * work が返した文書は、直後の load() で見えるように控えにも入れる。
   */
  function transact<T>(
    work: (tx: Transaction) => Promise<{ result: T; written: DocumentReference<any, any>[] }>,
  ): Promise<T> {
    const run = queue.then(async () => {
      const { result, written } = await runTransaction(db, work)
      // 保存は済んでいる。読み直しに失敗しても、後から届く変更で追いつく
      // 読み込みのように大量に変えたときは、1つずつだと遅いので、まとめて読む
      await Promise.allSettled(
        written.length > 10
          ? [
              getDocFromServer(catalogRef),
              getDocsFromServer(collection(db, 'weeks')),
              getDocsFromServer(collection(db, 'shopping')),
            ]
          : written.map((ref) => getDocFromServer(ref)),
      )
      return result
    })
    queue = run.catch(() => {})
    return run
  }

  /**
   * 料理、材料、週を読み、work で書き換えた分だけ保存する。途中で失敗したら、何も変えない。
   * 終わって書き残した週は普段は読まない。要るときは extraWeekId で渡す。
   */
  function write<T>(work: (data: Working) => T, extraWeekId?: string): Promise<T> {
    return transact(async (tx) => {
      const catalog = (await tx.get(catalogRef)).data()
      if (!catalog) throw new Error('共有データがありません')
      const weeks = new Map(catalog.weeks.map((w) => [w.id, placeholder(w)]))
      await Promise.all(
        catalog.weeks
          .filter((w) => !w.frozen || w.id === extraWeekId)
          .map(async ({ id }) => {
            const week = (await tx.get(weekRef(id))).data()
            if (week) weeks.set(id, week)
            else weeks.delete(id)
          }),
      )
      const before: Working = {
        dishes: new Map(catalog.dishes.map((d) => [d.id, d])),
        ingredients: new Map(catalog.ingredients.map((i) => [i.id, i])),
        weeks,
      }
      const after: Working = {
        dishes: new Map(before.dishes),
        ingredients: new Map(before.ingredients),
        weeks: new Map(before.weeks),
      }
      const result = work(after)

      const written: DocumentReference<any, any>[] = []
      for (const [id, week] of after.weeks) {
        if (before.weeks.get(id) === week) continue
        tx.set(weekRef(id), clean(week))
        written.push(weekRef(id))
      }
      const next: Catalog = {
        ...catalog,
        dishes: [...after.dishes.values()],
        ingredients: [...after.ingredients.values()],
        // 読まなかった週は、終わって書き残した週なので、印はそのまま
        weeks: [...after.weeks.values()].map(entryOf),
      }
      if (JSON.stringify(next) !== JSON.stringify(catalog)) {
        tx.set(catalogRef, clean(next))
        written.push(catalogRef)
      }
      return { result, written }
    })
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

  /**
   * もう変えられない週か。相手の端末が先に日付をまたいで書き残した週も含める。
   * 書き残した週は中身を読まずに代用品で扱うので、ここで断らないと中身が消える。
   */
  const isClosed = (week: Week) => !!week.snapshot || isFinished(week, getToday())

  /** 変えてよい週を取り出す。終わった週は変えられない */
  function openWeek(weeks: Map<string, Week>, weekId: string): Week {
    const week = weeks.get(weekId)
    if (!week) throw new PlanError('この週は見つかりませんでした')
    if (isClosed(week)) throw new PlanError('終わった週は変更できません')
    return week
  }

  function checkDate(startDate: string, date: string) {
    if (!weekDates(startDate).includes(date)) {
      throw new PlanError('この日は、今の7日間に入っていません。閉じて選び直してください')
    }
  }

  /** 週を変える。終わった週は変えられない */
  function writeWeek(weekId: string, change: (week: Week, all: Week[]) => Week): Promise<void> {
    return write(({ weeks }) => {
      const week = openWeek(weeks, weekId)
      weeks.set(weekId, {
        ...change(week, [...weeks.values()]),
        updatedAt: new Date().toISOString(),
      })
    })
  }

  /**
   * 買い物リストの印を変える。圏外でもできるように、届くのを待たずに控えだけを変えて戻る。
   * 電波が戻ったら、Firestoreが自動で送る。
   */
  function sendShopping(weekId: string, patch: object) {
    sending++
    setDoc(shoppingRef(weekId), patch, { merge: true })
      .catch(console.error)
      .finally(() => sending--)
  }

  async function writeShopping(weekId: string, patch: object): Promise<void> {
    openWeek(new Map((await readWeeks()).map((w) => [w.id, w])), weekId)
    sendShopping(weekId, patch)
  }

  /** その開始日の週を変える。まだなければ作る。週のIDを返す */
  function changeWeekFrom(
    weeks: Map<string, Week>,
    startDate: string,
    change: (week: Week) => Week,
  ): string {
    const today = getToday()
    const now = new Date().toISOString()
    const all = [...weeks.values()]
    let week = all.find((w) => w.startDate === startDate)
    if (!week) {
      const problem = startDateProblem(startDate, all, today)
      if (problem) throw new PlanError(problem)
      week = { id: newId(), startDate, meals: [], createdAt: now, updatedAt: now }
    }
    if (isClosed(week)) throw new PlanError('終わった週は変更できません')
    weeks.set(week.id, { ...change(week), updatedAt: now })
    return week.id
  }

  return {
    async load() {
      const [{ dishes, ingredients, sectionOrder }, weeks] = await Promise.all([
        readCatalog(),
        readWeeks(),
      ])
      dishes.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
      const lastId = lastWeek.get()?.weekId
      const today = getToday()
      return {
        dishes,
        ingredients,
        weeks,
        sectionOrder: completeSectionOrder(sectionOrder?.order),
        lastWeekId: weeks.find((w) => w.id === lastId && !isFinished(w, today))?.id,
      }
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
        const dropped = new Set<string>()
        for (const week of [...weeks.values()]) {
          if (isFinished(week, today) || !usesDish(week, id)) continue
          for (const b of batchesOf(week)) if (b.dishId === id) dropped.add(b.id)
          weeks.set(week.id, {
            ...week,
            meals: week.meals.filter((m) => m.dishId !== id),
            batches: batchesOf(week).filter((b) => b.dishId !== id),
            updatedAt: new Date().toISOString(),
          })
        }
        dropBatchMeals(weeks, dropped)
      })
    },

    addMeal(startDate, date, dishId) {
      return write(({ dishes, weeks }) => {
        if (!dishes.has(dishId)) throw new PlanError('この料理は削除されています')
        checkDate(startDate, date)
        return changeWeekFrom(weeks, startDate, (week) => {
          // 同じ日に同じ料理は1つだけ。量は人数で変える
          if (week.meals.some((m) => m.date === date && m.dishId === dishId)) return week
          const meal: Meal = { id: newId(), date, dishId, servings: DEFAULT_SERVINGS }
          return { ...week, meals: [...week.meals, meal] }
        })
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

    addBatch(startDate, dishId) {
      return write(({ dishes, weeks }) => {
        if (!dishes.has(dishId)) throw new PlanError('この料理は削除されています')
        return changeWeekFrom(weeks, startDate, (week) => {
          const batches = batchesOf(week)
          // 同じ週に同じ料理は1つだけ
          if (batches.some((b) => b.dishId === dishId)) return week
          const updatedAt = new Date().toISOString()
          const batch: Batch = { id: newId(), dishId, eaten: false, updatedAt }
          return { ...week, batches: [...batches, batch] }
        })
      })
    },

    removeBatch(weekId, batchId) {
      return write(({ weeks }) => {
        const week = openWeek(weeks, weekId)
        if (!batchesOf(week).some((b) => b.id === batchId)) return
        weeks.set(weekId, {
          ...week,
          batches: batchesOf(week).filter((b) => b.id !== batchId),
          updatedAt: new Date().toISOString(),
        })
        dropBatchMeals(weeks, new Set([batchId]))
      })
    },

    async addBatchMeal(startDate, date, batchId) {
      const maker = (await readWeeks()).find((w) => batchesOf(w).some((b) => b.id === batchId))
      return write(({ weeks }) => {
        const madeIn = [...weeks.values()].find((w) => batchesOf(w).some((b) => b.id === batchId))
        if (!madeIn || madeIn.startDate > startDate) {
          throw new PlanError('この作り置きは見つかりませんでした')
        }
        if (batchesOf(madeIn).some((b) => b.id === batchId && b.eaten)) {
          throw new PlanError('この作り置きは、もう食べきっています')
        }
        checkDate(startDate, date)
        return changeWeekFrom(weeks, startDate, (week) => {
          const batchMeals = batchMealsOf(week)
          if (batchMeals.some((m) => m.date === date && m.batchId === batchId)) return week
          return { ...week, batchMeals: [...batchMeals, { id: newId(), date, batchId }] }
        })
      }, maker?.id)
    },

    removeBatchMeal(weekId, batchMealId) {
      return writeWeek(weekId, (week) => ({
        ...week,
        batchMeals: batchMealsOf(week).filter((m) => m.id !== batchMealId),
      }))
    },

    setEaten(weekId, batchId, eaten) {
      // 次の週以降に食べきることがあるので、これだけは終わった週でも変えられる
      return write(({ weeks }) => {
        const week = weeks.get(weekId)
        if (!week || !batchesOf(week).some((b) => b.id === batchId)) {
          throw new PlanError('この作り置きは見つかりませんでした')
        }
        const updatedAt = new Date().toISOString()
        weeks.set(weekId, {
          ...week,
          batches: batchesOf(week).map((b) => (b.id === batchId ? { ...b, eaten, updatedAt } : b)),
          updatedAt,
        })
      }, weekId)
    },

    changeStartDate(weekId, startDate) {
      return writeWeek(weekId, (week, all) => {
        const problem = startDateProblem(startDate, all, getToday(), weekId)
        if (problem) throw new PlanError(problem)
        return { ...week, startDate }
      })
    },

    setChecked(weekId, line, checked) {
      const check: Check = {
        name: line.name,
        unit: line.measure?.unit ?? null,
        amount: line.measure?.amount ?? null,
      }
      return writeShopping(weekId, {
        checks: { [checkKey(check)]: checked ? check : deleteField() },
      })
    },

    setAtHome(weekId, name, atHome) {
      return writeShopping(weekId, { atHome: { [homeKey(name)]: atHome ? name : deleteField() } })
    },

    async addExtra(startDate, item) {
      const saved = (await readWeeks()).find((w) => w.startDate === startDate)
      const weekId =
        saved?.id ?? (await write(({ weeks }) => changeWeekFrom(weeks, startDate, (week) => week)))
      const id = newId()
      const extra = {
        id,
        name: item.name.trim(),
        amount: item.amount.trim(),
        section: item.section,
        updatedAt: new Date().toISOString(),
        order: nextOrder(),
      }
      await writeShopping(weekId, { extras: { [id]: extra } })
      return weekId
    },

    setExtraChecked(weekId, extraId, checked) {
      return writeShopping(weekId, {
        extraChecks: { [extraId]: checked ? new Date().toISOString() : deleteField() },
      })
    },

    removeExtra(weekId, extraId) {
      return writeShopping(weekId, {
        extras: { [extraId]: deleteField() },
        extraChecks: { [extraId]: deleteField() },
      })
    },

    moveSection(id, step) {
      return transact(async (tx) => {
        const catalog = (await tx.get(catalogRef)).data()
        if (!catalog) throw new Error('共有データがありません')
        const order = moveInOrder(completeSectionOrder(catalog.sectionOrder?.order), id, step)
        const sectionOrder = { order, updatedAt: new Date().toISOString() }
        tx.set(catalogRef, { ...catalog, sectionOrder })
        return { result: undefined, written: [catalogRef] }
      })
    },

    async rememberWeek(weekId) {
      const week = (await readWeeks()).find((w) => w.id === weekId)
      if (week && !isFinished(week, getToday())) {
        lastWeek.set({ weekId, updatedAt: new Date().toISOString() })
      }
    },

    async exportAll() {
      const [{ dishes, ingredients, sectionOrder }, weeks] = await Promise.all([
        readCatalog(),
        readWeeks(),
      ])
      const last = lastWeek.get()
      const settings: Setting[] = []
      if (sectionOrder) settings.push({ id: 'sectionOrder', ...sectionOrder })
      if (last) settings.push({ id: 'lastWeek', ...last })
      return { dishes, ingredients, weeks, settings }
    },

    async replaceAll({ dishes, ingredients, weeks, settings }) {
      const order = settings.find((s) => s.id === 'sectionOrder')
      const last = settings.find((s) => s.id === 'lastWeek')
      const now = new Date().toISOString()
      await transact(async (tx) => {
        const old = (await tx.get(catalogRef)).data()?.weeks ?? []
        const kept = new Set(weeks.map((w) => w.id))
        const written: DocumentReference<any, any>[] = [catalogRef]
        for (const { id } of old) {
          if (kept.has(id)) continue
          tx.delete(weekRef(id)).delete(shoppingRef(id))
          written.push(weekRef(id), shoppingRef(id))
        }
        for (const { shopping, ...week } of weeks) {
          tx.set(weekRef(week.id), clean(week))
          if (shopping) tx.set(shoppingRef(week.id), clean(toShoppingDoc(shopping, now)))
          else tx.delete(shoppingRef(week.id))
          written.push(weekRef(week.id), shoppingRef(week.id))
        }
        const catalog: Catalog = { dishes, ingredients, weeks: weeks.map(entryOf) }
        if (order) catalog.sectionOrder = { order: order.order, updatedAt: order.updatedAt }
        tx.set(catalogRef, clean(catalog))
        return { result: undefined, written }
      })
      lastWeek.set(last && { weekId: last.weekId, updatedAt: last.updatedAt })
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    hasUnsent: () => sending > 0 || unsent,

    close,
  }
}
