import { FirebaseError } from 'firebase/app'
import {
  collection,
  deleteField,
  doc,
  getDocFromCache,
  getDocsFromCache,
  onSnapshot,
  runTransaction,
  setDoc,
  writeBatch,
  type DocumentReference,
  type Firestore,
  type FirestoreError,
  type FieldValue,
  type Transaction,
} from 'firebase/firestore'
import { normalizeText } from '../domain/dishForm'
import { answer, groupsWith, namesOf, tidyNames } from '../domain/sameNames'
import { choiceWithout, nextChoice, withOthers, type ChoicePick } from '../domain/choices'
import { newId } from '../domain/id'
import { kindOf } from '../domain/kinds'
import { homeKey } from '../domain/itemKey'
import {
  EMPTY_SHOPPING,
  completeSectionOrder,
  TINY,
  moveInOrder,
  type Part,
} from '../domain/shopping'
import type {
  AllData,
  Batch,
  Candidate,
  Choice,
  Dish,
  DishDraft,
  DishItem,
  ExtraItem,
  Ingredient,
  Meal,
  NameGroup,
  OtherName,
  SameNames,
  SectionId,
  Setting,
  Shopping,
  SourceMarks,
  Remnant,
  Staple,
  StapleState,
  Week,
  Weight,
} from '../domain/types'
import {
  addDays,
  batchMealsOf,
  batchesOf,
  candidatesOf,
  dropServings,
  isFinished,
  localToday,
  startDateProblem,
  usesDish,
  weekDates,
} from '../domain/week'
import { localLastWeek, type LastWeek } from './lastWeek'
import { SEED_DISHES, SEED_SAME, SEED_SECTIONS, SEED_WEIGHTS } from './seed'
import { REMNANTS_ID, fromRemnantsDoc, toRemnantsDoc, type RemnantsDoc } from './remnantsDoc'
import {
  STAPLES_ID,
  fromStaplesDoc,
  seedStaples,
  toStaplesDoc,
  type StaplesDoc,
} from './staplesDoc'
import {
  SHOPPING_ID,
  fromShoppingDoc,
  toShoppingDoc,
  type ShoppingDoc,
  type SourcesPatch,
} from './shoppingDoc'

export interface Data {
  dishes: Dish[]
  ingredients: Ingredient[]
  /** 開始日順 */
  weeks: Week[]
  sectionOrder: SectionId[]
  staples: Staple[]
  /** 使いかけ */
  remnants: Remnant[]
  shopping: Shopping
  weights: Weight[]
  same: SameNames
  /** 最後に見ていた週。もう終わっていれば undefined */
  lastWeekId: string | undefined
}

export interface Status {
  offline: boolean
  /** まだ相手に届いていない変更があるか */
  unsent: boolean
}

/** そのまま画面に出せる理由を持つエラー */
export class PlanError extends Error {}

/** リストから消す、チェック済みの行 */
export interface CheckedRows {
  parts: Part[]
  stapleIds: string[]
  extraIds: string[]
}

/** 料理を入れる場所。date がなければ、作り置き枠か候補 */
export interface MealSlot {
  /** まだ保存していない新しい週なら undefined */
  weekId?: string
  startDate: string
  date?: string
  /** 作り置き枠ではなく、今週の副菜・汁物の候補に入れるか */
  candidate?: boolean
}

/**
 * データの読み書きの窓口。画面はこれだけを使い、Firestoreを直接触らない。
 */
export interface Repository {
  load(): Promise<Data>
  /** addTo があれば、献立か作り置き枠、候補にも一緒に入れ、その週のIDを返す。片方だけ保存されることはない */
  saveDish(draft: DishDraft, addTo?: MealSlot): Promise<string | void>
  /** 今の週と先の週の献立と作り置き枠、候補からも外す */
  /** baseUpdatedAt は画面を開いたときの updatedAt。その後に相手が変えていたら、消さない */
  deleteDish(id: string, baseUpdatedAt?: string): Promise<void>
  /** 献立に料理を足す。その開始日の週がなければ作る。週のIDを返す */
  addMeal(startDate: string, date: string, dishId: string): Promise<string>
  removeMeal(weekId: string, mealId: string): Promise<void>
  /**
   * 今週の副菜・汁物の候補を1回分足す。その開始日の週がなければ作る。週のIDを返す。
   * first なら、もう入っている料理は増やさない（続けて押しても1回分だけ）
   */
  addCandidate(startDate: string, dishId: string, first?: boolean): Promise<string>
  removeCandidates(weekId: string, candidateIds: string[]): Promise<void>
  /**
   * その料理の候補を1回分だけ外す。boughtIds は買った分で、ほかに残っていれば外さない。
   * 押したときの画面にまだ出ていない、足したばかりの分も、買った分より先に外す
   */
  reduceCandidate(weekId: string, dishId: string, boughtIds: string[]): Promise<void>
  /** 候補の1回分を日付に移す。相手が先に使っていたら、同じ料理の別の1回分を使う */
  useCandidate(weekId: string, date: string, candidate: Candidate): Promise<void>
  /** 候補から日付に入れた料理を、候補に戻す */
  returnToCandidates(weekId: string, mealId: string): Promise<void>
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
  /** 献立の料理を、同じ週の別の日に移す。IDは変わらないので、買い物リストの印も残る */
  moveMeal(weekId: string, mealId: string, date: string): Promise<void>
  /** parts は画面に出ている行の中身。そのときの量までをチェックしたことにする */
  setChecked(parts: Part[], checked: boolean): Promise<void>
  /** parts の献立の分だけを「家にある」にする、または戻す */
  setAtHome(parts: Part[], atHome: boolean): Promise<void>
  /**
   * 「どちらでもいい」材料の、どれを使うかを選ぶ。圏外でもできる。
   * 「まだ決めない」との間で変えたときは、チェックや「家にある」を引き継ぐ。別の候補へ変えたときは引き継がない
   */
  choose(picks: ChoicePick[]): Promise<void>
  /** 手で足す */
  addExtra(item: Pick<ExtraItem, 'name' | 'amount' | 'section'>): Promise<void>
  setExtraChecked(extraId: string, checked: boolean): Promise<void>
  removeExtra(extraId: string): Promise<void>
  /** チェックした行をリストから消す。戻り値を呼ぶと、消した行だけを元に戻す */
  removeChecked(rows: CheckedRows): Promise<() => Promise<void>>
  /** base は編集を始めたときの内容。なければ追加する。同じ名前の物は2つ登録できない。heading を省くと自動 */
  saveStaple(item: Pick<Staple, 'name' | 'amount' | 'section' | 'heading'>, base?: Staple): Promise<void>
  setStapleState(id: string, state: StapleState): Promise<void>
  removeStaple(id: string): Promise<void>
  /** 買い物リストで常備品を買ったことにする、または戻す。常備品の状態も一緒に変わる */
  setStapleBought(id: string, bought: boolean): Promise<void>
  /** 使いかけを登録する、または直す。base は編集を始めたときの内容。同じ物は2つ登録できない */
  saveRemnant(item: Pick<Remnant, 'name' | 'note'>, base?: Remnant): Promise<void>
  /** 使い切ったので消す。戻り値を呼ぶと、元に戻す */
  useUpRemnant(id: string): Promise<() => Promise<void>>
  moveSection(id: SectionId, step: -1 | 1): Promise<void>
  /** 目安の重さを足す、または直す。base は編集を始めたときの内容 */
  saveWeight(weight: Weight, base?: Weight): Promise<void>
  removeWeight(name: string): Promise<void>
  /**
   * 同じ物の組を作る、または直す。先頭が代表。base は編集を始めたときの内容。
   * ほかの組にある名前が入っていれば、merge のときだけ、その組を丸ごとまとめる
   */
  saveGroup(names: string[], base?: NameGroup, merge?: boolean): Promise<void>
  removeGroup(group: NameGroup): Promise<void>
  /** 「同じ？」に答える */
  answerQuestion(id: string, isSame: boolean): Promise<void>
  /** 最後に見ていた週として覚える。終わった週なら何もしない */
  rememberWeek(weekId: string): Promise<void>
  exportAll(): Promise<AllData>
  /** 今のデータを全部消して置き換える。途中で失敗したら元のまま */
  replaceAll(data: AllData): Promise<void>
  /** 相手の変更が届いたときなど、読み直しが要るたびに呼ばれる。戻り値でやめる */
  subscribe(listener: () => void): () => void
  status(): Status
  close(): void
}

/** 週の一覧。終わって書き残した週は、普段は中身を読まなくてよい */
interface WeekEntry {
  id: string
  startDate: string
  frozen: boolean
  /** この週の献立の文書を最後に変えたときの番号 */
  rev?: number
}

/**
 * 料理、材料、週の一覧を1つにまとめた文書。
 * 献立などの変更は必ずこれを読んでから書くので、2人が同時に変えても、
 * 週の重なりや材料の重複が起きない。
 */
interface Catalog {
  /** 変えるたびに1増える番号。文書は別々に届くので、全部そろったかをこれで見分ける */
  rev?: number
  dishes: Dish[]
  ingredients: Ingredient[]
  weeks: WeekEntry[]
  sectionOrder?: { order: SectionId[]; updatedAt: string }
  /** 目安の重さ。一度も変えていなければなく、最初の値を使う */
  weights?: Weight[]
  /** 同じ物の組。一度も変えていなければなく、最初の組を使う */
  same?: SameNames
  /** 買い物リストの印の文書を、読み込みで置き換えたときの番号 */
  shoppingRev?: number
  /**
   * 最近の操作と、その結果。保存の返事だけが途切れると同じ操作がやり直されるので、
   * もう済んでいるかをこれで見分け、二重に入らないようにする。
   */
  ops?: { id: string; result: string | null }[]
}

/**
 * 人数の設定はなくしたが、値は残しておく。前の版のアプリは料理の人数で割り算をするので、
 * ないと、相手の端末がまだ前の版のときに、量が「NaN」になって共有データに書き込まれてしまう。
 */
const KEPT_SERVINGS = 2

/** 覚えておく操作の数。やり直しの間に相手が挟む分を見込む */
const OPS_KEPT = 20

/** 常備品の文書のうち、変える所だけ */
type StaplesPatch = { items?: Record<string, object>; states?: Record<string, unknown> }

/** 献立の文書 */
type WeekDoc = Week & { rev?: number }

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
    servings: KEPT_SERVINGS,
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

/** その料理のどれかが使う材料か。「どちらでもいい」候補も含める */
function usedIn(dishes: Dish[]): (ingredient: Ingredient) => boolean {
  const items = dishes.flatMap((d) => d.items)
  const ids = new Set(items.map((i) => i.ingredientId))
  const names = new Set(items.flatMap((i) => i.others ?? []).map((o) => o.name))
  return ({ id, name }) => ids.has(id) || names.has(name)
}

/**
 * 終わった週に、当時の料理と材料を書き残す。
 * 料理を変える直前に呼ぶので、週が終わってから変えていない今の内容が、当時の内容になる。
 */
function freezeFinishedWeeks({ dishes, ingredients, weeks }: Working, today: string) {
  for (const week of weeks.values()) {
    if (week.snapshot || !isFinished(week, today)) continue
    const usedDishes = [...dishes.values()].filter((d) => usesDish(week, d.id))
    const isUsed = usedIn(usedDishes)
    weeks.set(week.id, {
      ...week,
      snapshot: {
        dishes: usedDishes,
        ingredients: [...ingredients.values()].filter(isUsed),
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

/** 電波が弱いときに、返事を待つ長さ */
const WAIT = 15_000
/** つながり直すまでの短い間は、圏外と言わずに待つ長さ */
const RECONNECT_WAIT = 5_000

const OFFLINE =
  '電波がないため、変更できませんでした。圏外でできるのは、買い物リストと常備品の変更だけです'
const UNSURE =
  '電波が弱く、保存できたか確かめられませんでした。電波のある所で、内容を確かめてください'

/** 終わった週の、買い物リストの印を残しておく日数 */
const KEEP_DAYS = 30

const CONFLICT =
  '相手が先にこの料理を変更しました。「やめる」で戻り、最新の内容を開き直してください'

const isUnreachable = (error: unknown) =>
  error instanceof FirebaseError &&
  (error.code === 'unavailable' || error.code === 'deadline-exceeded')

/** 決めた長さだけ待つ。間に合わなければ undefined */
async function within<T>(ms: number, promise: Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  try {
    return await Promise.race([promise, limit])
  } finally {
    clearTimeout(timer)
  }
}

/** 材料を買う元になる、献立と作り置き、候補のID */
const sourceIdsIn = (week: Week) =>
  [...week.meals, ...batchesOf(week), ...candidatesOf(week)].map((m) => m.id)

/** Firestoreは undefined を保存できないので、項目ごと取り除く */
const clean = <T extends object>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const entryOf = (week: WeekDoc, rev: number): WeekEntry => ({
  id: week.id,
  startDate: week.startDate,
  frozen: !!week.snapshot,
  rev,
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

/** 空の項目を送ると、相手の分まで空で上書きしてしまうので、中身のある物だけにする */
const withoutEmpty = (maps: Record<string, object>) =>
  Object.fromEntries(Object.entries(maps).filter(([, map]) => Object.keys(map).length > 0))

const isSameGroup = (a: NameGroup, b: NameGroup) => JSON.stringify(a.names) === JSON.stringify(b.names)

/**
 * 「どちらでもいい」材料の印が、同じ料理のほかの材料と混ざらないように、印の名前が重なったら変える。
 * 豚肉だけの行と分け合っていると、牛肉を選んだときに、豚肉の印まで効いてしまう。
 * 前からある候補の印は変えずに、新しく足したほうを変える
 */
function separateMarks(
  rows: { name: string; markName?: string | undefined; others: OtherName[]; isOldSlot: boolean }[],
) {
  /** 値は、その印を「どちらでもいい」材料で使っているか */
  const used = new Map<string, boolean>()
  /** 前から候補のある行、候補のない行、新しく候補を足した行の順 */
  const orderOf = ({ isOldSlot, others }: (typeof rows)[number]) =>
    isOldSlot ? 0 : others.length === 0 ? 1 : 2
  for (const row of [...rows].sort((a, b) => orderOf(a) - orderOf(b))) {
    const isSlot = row.isOldSlot || row.others.length > 0
    const taken = used.get(row.markName ?? row.name)
    if (taken !== undefined && (taken || isSlot)) row.markName = `${row.name} ${newId()}`
    used.set(row.markName ?? row.name, isSlot)
  }
}

/** 編集を始めた後で相手が変えた組は、上書きしない */
function withoutGroup({ groups }: SameNames, group: NameGroup): NameGroup[] {
  if (!groups.some((g) => isSameGroup(g, group))) {
    throw new PlanError('相手が先にこの組を変更しました。「やめる」で戻り、開き直してください')
  }
  return groups.filter((g) => !isSameGroup(g, group))
}

type SourcePatch = Partial<Omit<Exclude<SourcesPatch<FieldValue>[string], FieldValue>, 'until'>>

/** 献立ごとの印の変更を、保存先の形にまとめる。同じ献立の別の材料も、消し合わないようにする */
function patchOf(parts: Part[], change: (part: Part) => SourcePatch): SourcesPatch<FieldValue> {
  const patch: Record<string, SourcePatch & { until: string }> = {}
  for (const part of parts) {
    const before = patch[part.sourceId]
    const { items, home } = change(part)
    patch[part.sourceId] = {
      until: part.until,
      ...((items || before?.items) && { items: { ...before?.items, ...items } }),
      ...((home || before?.home) && { home: { ...before?.home, ...home } }),
    }
  }
  return patch
}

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
  const shoppingRef = doc(db, 'shopping', SHOPPING_ID) as DocumentReference<ShoppingDoc, ShoppingDoc>
  const staplesRef = doc(db, 'shopping', STAPLES_ID)
  const remnantsRef = doc(db, 'shopping', REMNANTS_ID)
  const listeners = new Set<() => void>()
  // 送信中の数だけだと、前に閉じたときの送り残しが分からないので、控えの状態も見る
  let sending = 0
  let unsent = false

  // 控えを新しく保つために、開いている間ずっと受け取り続ける
  const stops: (() => void)[] = []
  const notify = () => {
    for (const listener of listeners) listener()
  }

  // 手元に届いている内容と、届くのを待っている処理
  let catalog: Catalog | undefined
  let weekRevs = new Map<string, number>()
  let shoppingRev = 0
  // 人数の設定が残っている週
  let servingsWeeks = new Set<string>()
  // サーバーの最新の内容が届いているか
  const synced = { catalog: false, weeks: false, shopping: false }
  let tidy: (() => void) | undefined
  const waiting = new Set<() => void>()
  const arrived = () => {
    for (const check of [...waiting]) check()
  }
  /** rev の変更と、それに関わる週と買い物リストが、全部手元に届くまで待つ */
  const arrival = (rev: number) =>
    new Promise<void>((resolve) => {
      const check = () => {
        if (!catalog || (catalog.rev ?? 0) < rev) return
        const complete = catalog.weeks.every(
          (w) => (weekRevs.get(w.id) ?? -1) >= (w.rev ?? 0),
        )
        if (!complete || shoppingRev < (catalog.shoppingRev ?? 0)) return
        waiting.delete(check)
        resolve()
      }
      waiting.add(check)
      check()
    })

  let offline = false
  let connected = false
  let reconnecting: ReturnType<typeof setTimeout> | undefined
  const setOffline = (value: boolean) => {
    clearTimeout(reconnecting)
    reconnecting = undefined
    if (offline === value) return
    offline = value
    notify()
  }
  const checkConnection = () => {
    if (navigator.onLine === false) setOffline(true)
    else if (connected) setOffline(false)
    else reconnecting ??= setTimeout(() => setOffline(true), RECONNECT_WAIT)
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', checkConnection)
    window.addEventListener('offline', checkConnection)
    stops.push(() => {
      window.removeEventListener('online', checkConnection)
      window.removeEventListener('offline', checkConnection)
    })
  }
  stops.push(() => clearTimeout(reconnecting))
  const close = () => {
    for (const stop of stops) stop()
    listeners.clear()
  }
  await new Promise<void>((resolve, reject) => {
    let ready = false
    // 前に開いたときの控えがあるか。初めての端末では、印が届く前に開かないように全部待つ
    let hasCopy = false
    // 最初の常備品が入っているか。入れている最中に、もう一度入れようとしない
    let seeded = false
    let seeding = false

    const update = () => {
      if (!ready) {
        const cached = hasCopy && catalog?.weeks.every((w) => weekRevs.has(w.id))
        const complete = synced.catalog && synced.weeks && synced.shopping && seeded
        if (!catalog || !(cached || complete)) return
        ready = true
        resolve()
      }
      notify()
      tidy?.()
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
          arrived()
          connected = !snapshot.metadata.fromCache
          checkConnection()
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
          weekRevs = new Map(snapshot.docs.map((d) => [d.id, (d.data().rev as number) ?? 0]))
          servingsWeeks = new Set(
            snapshot.docs
              .filter((d) => (d.data() as WeekDoc).meals.some((m) => m.servings !== undefined))
              .map((d) => d.id),
          )
          arrived()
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
          shoppingRev = (snapshot.docs.find((d) => d.id === SHOPPING_ID)?.data().rev as number) ?? 0
          arrived()
          synced.shopping ||= !snapshot.metadata.fromCache
          seeded = !!snapshot.docs.find((d) => d.id === STAPLES_ID)?.data().seeded
          if (!seeded && !seeding && !snapshot.metadata.fromCache) {
            seeding = true
            createStaples()
              .catch((error: FirestoreError) => {
                // 使い始めた後なら止めない。次に変更が届いたときに、もう一度試す
                if (ready) console.error(error)
                else fail(error)
              })
              .finally(() => {
                seeding = false
              })
          }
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

  /** 削除した物が復活しないように、最初の1回だけ入れる */
  function createStaples(): Promise<void> {
    return runTransaction(db, async (tx) => {
      const current = ((await tx.get(staplesRef)).data() ?? {}) as StaplesDoc
      if (current.seeded) return
      const staples = seedStaples(fromStaplesDoc(current), new Date().toISOString())
      tx.set(staplesRef, toStaplesDoc(staples))
    })
  }

  /** まだ書いていない文書は控えにもなく、getDocFromCache では失敗するので、集まりごと読む */
  async function readMarks(id: string): Promise<object> {
    const { docs } = await getDocsFromCache(collection(db, 'shopping'))
    return docs.find((d) => d.id === id)?.data() ?? {}
  }

  const readStaples = async () => fromStaplesDoc((await readMarks(STAPLES_ID)) as StaplesDoc)
  const readRemnantsDoc = async () => (await readMarks(REMNANTS_ID)) as RemnantsDoc
  const readShoppingDoc = async () => (await readMarks(SHOPPING_ID)) as ShoppingDoc

  async function readCatalog(): Promise<Catalog> {
    const copy = (await getDocFromCache(catalogRef)).data()
    if (!copy) throw new Error('共有データがありません')
    return copy
  }

  /** 端末の控えから、開始日順に全部の週を読む。一覧にない週は、消した週なので出さない */
  async function readWeeks(): Promise<Week[]> {
    const [{ weeks: entries, dishes }, weeks] = await Promise.all([
      readCatalog(),
      getDocsFromCache(collection(db, 'weeks')),
    ])
    const listed = new Set(entries.map((w) => w.id))
    const dishIds = new Set(dishes.map((d) => d.id))
    return weeks.docs
      .filter((d) => listed.has(d.id))
      .map((d): Week => {
        const { rev: _rev, ...week } = d.data() as WeekDoc
        if (!week.candidates) return week
        // 候補を知らない前の版で料理を削除すると、候補だけが残る。書き出したファイルが読めなくなるので除く
        const known = (id: string) =>
          dishIds.has(id) || !!week.snapshot?.dishes.some((s) => s.id === id)
        return { ...week, candidates: week.candidates.filter((c) => known(c.dishId)) }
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
   * 直後の load() で見えるように、変更が手元に届くまで待ってから戻る。
   * work は、結果（作った週のIDなど）と、変えた後の内容を返す。何も変えなければ next は undefined
   */
  function transact<T extends string | void>(
    work: (
      tx: Transaction,
      catalog: Catalog,
      rev: number,
    ) => Promise<{ result: T; next: Catalog | undefined }>,
  ): Promise<T> {
    const id = newId()
    const run = queue.then(async () => {
      if (navigator.onLine === false) throw new PlanError(OFFLINE)
      // 一度でも保存を頼んだら、返事がなくても保存されているかもしれない
      let sent = false
      let expired = false
      const attempt = runTransaction(db, async (tx) => {
        const catalog = (await tx.get(catalogRef)).data()
        if (!catalog) throw new Error('共有データがありません')
        const done = catalog.ops?.find((op) => op.id === id)
        if (done) return { result: (done.result ?? undefined) as T, rev: catalog.rev }
        const rev = (catalog.rev ?? 0) + 1
        const { result, next } = await work(tx, catalog, rev)
        // 諦めたと画面に出した後で、保存されてしまわないようにする
        if (expired) throw new PlanError(OFFLINE)
        if (!next) return { result, rev: undefined }
        const ops = [...(catalog.ops ?? []), { id, result: (result as string | undefined) ?? null }].slice(-OPS_KEPT)
        tx.set(catalogRef, clean({ ...next, rev, ops }))
        sent = true
        return { result, rev }
      })
      const outcome = await within(WAIT, attempt).catch((error: unknown) => {
        if (isUnreachable(error)) return undefined
        throw error
      })
      if (!outcome) {
        expired = true
        attempt.catch(() => {})
        throw new PlanError(sent ? UNSURE : OFFLINE)
      }
      // 保存は済んでいる。間に合わなくても、後から届く変更で追いつく
      if (outcome.rev !== undefined) await within(WAIT, arrival(outcome.rev))
      return outcome.result
    })
    queue = run.catch(() => {})
    return run
  }

  /**
   * 料理、材料、週を読み、work で書き換えた分だけ保存する。途中で失敗したら、何も変えない。
   * 終わって書き残した週は普段は読まない。要るときは extraWeekId で渡す。
   */
  function write<T extends string | void>(
    work: (data: Working, catalog: Catalog) => T,
    { extraWeekId }: { extraWeekId?: string } = {},
  ): Promise<T> {
    return transact(async (tx, catalog, rev) => {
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
        ingredients: new Map(withOthers(catalog.dishes, catalog.ingredients).map((i) => [i.id, i])),
        weeks,
      }
      const after: Working = {
        dishes: new Map(before.dishes),
        ingredients: new Map(before.ingredients),
        weeks: new Map(before.weeks),
      }
      const result = work(after, catalog)

      const entries = new Map(catalog.weeks.map((w) => [w.id, w]))
      const next: Catalog = {
        ...catalog,
        dishes: [...after.dishes.values()],
        ingredients: [...after.ingredients.values()],
        weeks: [...after.weeks.values()].map((week) => {
          const entry = entries.get(week.id)
          if (entry && before.weeks.get(week.id) === week) return entry
          tx.set(weekRef(week.id), clean({ ...week, rev }))
          return entryOf(week, rev)
        }),
      }
      const same = JSON.stringify(next) === JSON.stringify(catalog)
      return { result, next: same ? undefined : next }
    })
  }

  /** 料理を変える。終わった週を先に書き残し、使わなくなった材料は後で消す */
  function writeDishes<T extends string | void>(
    work: (data: Working, catalog: Catalog) => T,
  ): Promise<T> {
    return write((data, catalog) => {
      freezeFinishedWeeks(data, getToday())
      const result = work(data, catalog)
      // 打ち間違いが候補に残り続けないように、どの料理も使わなくなった材料は消す
      const isUsed = usedIn([...data.dishes.values()])
      for (const ingredient of [...data.ingredients.values()]) {
        if (!isUsed(ingredient)) data.ingredients.delete(ingredient.id)
      }
      return result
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
  const sendShopping = (patch: object) => send(setDoc(shoppingRef, patch, { merge: true }))

  /**
   * 献立の印を変える。終わった週や外した献立の印がたまり続けないように、一緒に消す。
   * 相手が足した献立や、変えた開始日が、まだ手元に届いていないかもしれないので、しばらく残す。
   */
  async function sendSources(patch: SourcesPatch<FieldValue>, others: object = {}) {
    const today = getToday()
    const [weeks, marks] = await Promise.all([readWeeks(), readShoppingDoc()])
    const alive = new Set(
      weeks
        .filter((w) => !isFinished(w, today))
        .flatMap((w) => [...w.meals, ...batchesOf(w), ...candidatesOf(w)].map((m) => m.id)),
    )
    const old = addDays(today, -KEEP_DAYS)
    const sources = { ...patch }
    for (const [id, { until = '' }] of Object.entries(marks.sources ?? {})) {
      if (!alive.has(id) && until < old) sources[id] ??= deleteField()
    }
    const all = withoutEmpty({ sources, ...others })
    if (Object.keys(all).length > 0) sendShopping(all)
  }

  const sendStaples = (patch: StaplesPatch) => send(setDoc(staplesRef, patch, { merge: true }))

  const sendRemnants = (items: Record<string, object>) =>
    send(setDoc(remnantsRef, { items }, { merge: true }))

  function send(writing: Promise<void>) {
    sending++
    writing
      .catch(console.error)
      .finally(() => {
        sending--
        notify()
      })
  }

  /** 選んでいた候補が料理からなくなった献立を、「まだ決めない」に戻す。後で足し直しても、選んだことにならないように */
  async function dropLostChoices(dishId: string) {
    const [{ dishes, ingredients, same = SEED_SAME }, weeks, { sources = {}, choices = {} }] =
      await Promise.all([readCatalog(), readWeeks(), readShoppingDoc()])
    const items = dishes.find((d) => d.id === dishId)?.items ?? []
    const { keyOf } = namesOf(same.groups, [])
    const dropped: Record<string, Record<string, Choice>> = {}
    for (const week of weeks) {
      if (isClosed(week)) continue
      for (const sourceId of sourceIdsIn(week)) {
        for (const item of items) {
          const now = choices[sourceId]?.[item.id]
          const first = ingredients.find((i) => i.id === item.ingredientId)?.name
          if (!now || now.to === null || first === undefined) continue
          const left = [first, ...(item.others ?? []).map((o) => o.name)].map(keyOf)
          if (left.includes(keyOf(now.to))) continue
          dropped[sourceId] = {
            ...dropped[sourceId],
            [item.id]: choiceWithout(now, item.markName ?? first, sources[sourceId]),
          }
        }
      }
    }
    if (Object.keys(dropped).length > 0) sendShopping({ choices: dropped })
  }

  const changeSame = (change: (same: SameNames) => SameNames) =>
    transact<void>(async (_tx, catalog) => ({
      result: undefined,
      next: { ...catalog, same: change(catalog.same ?? SEED_SAME) },
    }))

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

  function putMeal(weeks: Map<string, Week>, startDate: string, date: string, dishId: string) {
    checkDate(startDate, date)
    return changeWeekFrom(weeks, startDate, (week) => {
      // 同じ日に同じ料理は1つだけ
      if (week.meals.some((m) => m.date === date && m.dishId === dishId)) return week
      const meal: Meal = { id: newId(), date, dishId }
      return { ...week, meals: [...week.meals, meal] }
    })
  }

  function putBatch(weeks: Map<string, Week>, startDate: string, dishId: string) {
    return changeWeekFrom(weeks, startDate, (week) => {
      const batches = batchesOf(week)
      // 同じ週に同じ料理は1つだけ
      if (batches.some((b) => b.dishId === dishId)) return week
      const updatedAt = new Date().toISOString()
      const batch: Batch = { id: newId(), dishId, eaten: false, updatedAt }
      return { ...week, batches: [...batches, batch] }
    })
  }

  function putCandidate(
    weeks: Map<string, Week>,
    startDate: string,
    dish: Dish,
    first = false,
    id = newId(),
  ) {
    if (kindOf(dish) === 'main') throw new PlanError('候補に入れられるのは、副菜と汁物だけです')
    return changeWeekFrom(weeks, startDate, (week) => {
      const candidates = candidatesOf(week)
      if (first && candidates.some((c) => c.dishId === dish.id)) return week
      return { ...week, candidates: [...candidates, { id, dishId: dish.id }] }
    })
  }

  // 献立に残っている人数を取り除く。相手の古い版のアプリが書き足したときも、また取り除く
  let tidying = false
  tidy = () => {
    if (tidying || !catalog || !synced.catalog || !synced.weeks) return
    const today = getToday()
    if (!catalog.weeks.some((w) => servingsWeeks.has(w.id) && !w.frozen && !isFinished(w, today))) {
      return
    }
    tidying = true
    write(({ weeks }) => {
      for (const [id, week] of [...weeks]) weeks.set(id, dropServings(week, getToday()))
    })
      .catch(console.error) // 画面では取り除いた形で見せている。次に変更が届いたときに、また試す
      .finally(() => {
        tidying = false
      })
  }
  tidy()

  return {
    async load() {
      const [catalog, weeks, staples, remnants, marks] = await Promise.all([
        readCatalog(),
        readWeeks(),
        readStaples(),
        readRemnantsDoc(),
        readShoppingDoc(),
      ])
      const { dishes, ingredients, sectionOrder, weights = SEED_WEIGHTS, same = SEED_SAME } = catalog
      dishes.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
      const lastId = lastWeek.get()?.weekId
      const today = getToday()
      return {
        dishes,
        ingredients: withOthers(dishes, ingredients),
        weeks: weeks.map((w) => dropServings(w, today)),
        sectionOrder: completeSectionOrder(sectionOrder?.order),
        staples,
        remnants: fromRemnantsDoc(remnants),
        shopping: fromShoppingDoc(marks),
        weights,
        same,
        lastWeekId: weeks.find((w) => w.id === lastId && !isFinished(w, today))?.id,
      }
    },

    async saveDish(draft, addTo) {
      const weekId = await writeDishes<string | void>(({ dishes, ingredients, weeks }, { same = SEED_SAME }) => {
        const now = new Date().toISOString()
        const current = draft.id === undefined ? undefined : dishes.get(draft.id)
        if (draft.baseUpdatedAt !== undefined && current?.updatedAt !== draft.baseUpdatedAt) {
          throw new PlanError(
            current ? CONFLICT : '相手がこの料理を削除しました。「やめる」で戻ってください',
          )
        }
        const names = namesOf(same.groups, [...ingredients.values()])
        const byName = new Map([...ingredients.values()].map((i) => [i.name, i]))
        const seen = new Map(
          Object.entries(draft.seenSections ?? {}).map(([n, section]) => [names.keyOf(n), section]),
        )
        const itemById = new Map(current?.items.map((i) => [i.id, i]))
        /** 編集する前の行の、全部の候補の名前 */
        const oldNamesOf = (old: DishItem | undefined) => {
          const first = old && ingredients.get(old.ingredientId)?.name
          return first === undefined ? [] : [first, ...(old?.others ?? []).map((o) => o.name)]
        }
        const rows = draft.items.map((item) => {
          const name = normalizeText(item.name)
          const keys = new Set([names.keyOf(name)])
          const others = (item.others ?? []).flatMap((o): OtherName[] => {
            const other = normalizeText(o.name)
            // 入力している間に、相手が候補どうしを同じ物にしていることがある
            if (keys.has(names.keyOf(other))) return []
            keys.add(names.keyOf(other))
            return [{ name: other, section: o.section }]
          })
          const old = item.was === undefined ? undefined : itemById.get(item.was)
          const oldNames = oldNamesOf(old)
          // 同じ物の別の書き方に直したときや、候補の一部を変えたときは、付けてある印の名前を引き継ぐ
          const mark = oldNames.some((n) => keys.has(names.keyOf(n)))
            ? (old?.markName ?? oldNames[0])
            : undefined
          const markName = mark === name ? undefined : mark
          const id = mark === undefined ? undefined : old?.id
          return { id, item, name, others, markName, isOldSlot: oldNames.length > 1 && mark !== undefined }
        })
        /** 組を外した後で、別の材料が印に使っている名前の材料を足したら、印が混ざらない名前にする */
        const separate = (name: string, was: string | undefined) => {
          const old = was === undefined ? undefined : itemById.get(was)
          const isNew = !old || ingredients.get(old.ingredientId)?.name !== name
          return isNew && rows.some((r) => r.markName === name && names.keyOf(r.name) !== names.keyOf(name))
            ? `${name} ${newId()}`
            : undefined
        }
        for (const row of rows) row.markName ??= separate(row.name, row.item.was)
        separateMarks(rows)
        /** 材料の一覧に入れ、売り場をそろえる */
        const register = (name: string, wanted: SectionId) => {
          let ingredient = byName.get(name)
          const key = names.keyOf(name)
          const current = names.sectionOf(name)
          const chosen = current === undefined || seen.get(key) !== wanted
          const section = chosen ? wanted : current
          if (!ingredient) {
            ingredient = { id: newId(), name, section, updatedAt: now }
            byName.set(name, ingredient)
            ingredients.set(ingredient.id, ingredient)
          }
          // 売り場は、同じ物の全部の書き方で1つ
          for (const other of chosen ? [...byName.values()] : []) {
            if (names.keyOf(other.name) !== key || other.section === section) continue
            const moved = { ...other, section, updatedAt: now }
            byName.set(other.name, moved)
            ingredients.set(other.id, moved)
          }
          return { id: ingredient.id, section }
        }
        const items = rows.map(({ id = newId(), item, name, others, markName }): DishItem => ({
          // 選んだ候補が残るように、編集した行のIDは変えない。別の材料に書き換えた行は、新しい行として扱う
          id,
          ingredientId: register(name, item.section).id,
          quantity: item.quantity,
          markName,
          ...(others.length > 0 && {
            others: others.map((o) => ({ ...o, section: register(o.name, o.section).section })),
          }),
        }))
        const id = draft.id ?? newId()
        const dish: Dish = {
          id,
          name: draft.name,
          kind: draft.kind ?? current?.kind,
          url: (draft.url ?? current?.url) || undefined,
          memo: (draft.memo ?? current?.memo) || undefined,
          servings: KEPT_SERVINGS,
          items,
          createdAt: dishes.get(id)?.createdAt ?? now,
          updatedAt: now,
        }
        dishes.set(id, dish)
        if (!addTo) return
        const { weekId, date, candidate } = addTo
        // 入力している間に相手が開始日を変えていても、同じ週に入れる
        const { startDate } = weekId === undefined ? addTo : openWeek(weeks, weekId)
        if (candidate) return putCandidate(weeks, startDate, dish)
        return date === undefined
          ? putBatch(weeks, startDate, id)
          : putMeal(weeks, startDate, date, id)
      })
      if (draft.id !== undefined) await dropLostChoices(draft.id)
      return weekId
    },

    deleteDish(id, baseUpdatedAt) {
      return writeDishes(({ dishes, weeks }) => {
        const current = dishes.get(id)
        if (current && baseUpdatedAt !== undefined && current.updatedAt !== baseUpdatedAt) {
          throw new PlanError(CONFLICT)
        }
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
            candidates: candidatesOf(week).filter((c) => c.dishId !== id),
            updatedAt: new Date().toISOString(),
          })
        }
        dropBatchMeals(weeks, dropped)
      })
    },

    addMeal(startDate, date, dishId) {
      return write(({ dishes, weeks }) => {
        if (!dishes.has(dishId)) throw new PlanError('この料理は削除されています')
        return putMeal(weeks, startDate, date, dishId)
      })
    },

    removeMeal(weekId, mealId) {
      return writeWeek(weekId, (week) => ({
        ...week,
        meals: week.meals.filter((m) => m.id !== mealId),
      }))
    },

    async addCandidate(startDate, dishId, first) {
      const id = newId()
      const weekId = await write(({ dishes, weeks }) => {
        const dish = dishes.get(dishId)
        if (!dish) throw new PlanError('この料理は削除されています')
        return putCandidate(weeks, startDate, dish, first, id)
      })
      // 候補の枠では回数分をまとめて選ぶので、増やした分も、ほかと同じ選び方にする
      const [weeks, { choices = {} }] = await Promise.all([readWeeks(), readShoppingDoc()])
      const all = candidatesOf(weeks.find((w) => w.id === weekId)).filter((c) => c.dishId === dishId)
      const others = all.filter((c) => c.id !== id).map((c) => choices[c.id] ?? {})
      const { dishes, ingredients } = await readCatalog()
      const dish = dishes.find((d) => d.id === dishId)
      if (others.length === 0 || others.length === all.length || !dish) return weekId
      const chosen: Record<string, Choice> = {}
      for (const item of dish.items) {
        const to = others[0]![item.id]?.to
        const first = item.markName ?? ingredients.find((i) => i.id === item.ingredientId)?.name
        if (to && first !== undefined && others.every((o) => o[item.id]?.to === to)) {
          chosen[item.id] = { to, mark: first, was: [] }
        }
      }
      if (Object.keys(chosen).length > 0) sendShopping({ choices: { [id]: chosen } })
      return weekId
    },

    removeCandidates(weekId, candidateIds) {
      return writeWeek(weekId, (week) => ({
        ...week,
        candidates: candidatesOf(week).filter((c) => !candidateIds.includes(c.id)),
      }))
    },

    reduceCandidate(weekId, dishId, boughtIds) {
      return writeWeek(weekId, (week) => {
        const all = candidatesOf(week)
        const same = all.filter((c) => c.dishId === dishId)
        const removed = same.findLast((c) => !boughtIds.includes(c.id)) ?? same.at(-1)
        return { ...week, candidates: all.filter((c) => c !== removed) }
      })
    },

    useCandidate(weekId, date, { id, dishId }) {
      return writeWeek(weekId, (week) => {
        checkDate(week.startDate, date)
        // 同じ日に同じ料理は1つだけ
        if (week.meals.some((m) => m.date === date && m.dishId === dishId)) return week
        const candidates = candidatesOf(week)
        const used =
          candidates.find((c) => c.id === id) ?? candidates.find((c) => c.dishId === dishId)
        if (!used) throw new PlanError('この候補は、もう残っていません')
        return {
          ...week,
          candidates: candidates.filter((c) => c !== used),
          meals: [...week.meals, { ...used, date, fromCandidates: true }],
        }
      })
    },

    returnToCandidates(weekId, mealId) {
      return writeWeek(weekId, (week) => {
        const meal = week.meals.find((m) => m.id === mealId)
        if (!meal) return week
        const { id, dishId } = meal
        return {
          ...week,
          meals: week.meals.filter((m) => m !== meal),
          candidates: [...candidatesOf(week), { id, dishId }],
        }
      })
    },

    addBatch(startDate, dishId) {
      return write(({ dishes, weeks }) => {
        if (!dishes.has(dishId)) throw new PlanError('この料理は削除されています')
        return putBatch(weeks, startDate, dishId)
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
      }, { extraWeekId: maker?.id })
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
      }, { extraWeekId: weekId })
    },

    changeStartDate(weekId, startDate) {
      return writeWeek(weekId, (week, all) => {
        const problem = startDateProblem(startDate, all, getToday(), weekId)
        if (problem) throw new PlanError(problem)
        return { ...week, startDate }
      })
    },

    moveMeal(weekId, mealId, date) {
      return writeWeek(weekId, (week) => {
        const meal = week.meals.find((m) => m.id === mealId)
        if (!meal) throw new PlanError('この料理は、もう献立から外れています')
        checkDate(week.startDate, date)
        if (week.meals.some((m) => m !== meal && m.date === date && m.dishId === meal.dishId)) {
          throw new PlanError('その日には、もう同じ料理が入っています')
        }
        return { ...week, meals: week.meals.map((m) => (m === meal ? { ...m, date } : m)) }
      })
    },

    async setChecked(parts, checked) {
      const { sources = {} } = await readShoppingDoc()
      return sendSources(
        patchOf(parts, ({ sourceId, key, need }) => ({
          items: {
            [key]: checked
              ? { checked: need }
              : {
                  // 相手が先に消していても、外したほうが後に届いたら、買う物に戻す
                  checked: deleteField(),
                  bought: sources[sourceId]?.items?.[key]?.bought ?? deleteField(),
                  done: deleteField(),
                },
          },
        })),
      )
    },

    async setAtHome(parts, atHome) {
      const { sources = {} } = await readShoppingDoc()
      return sendSources(
        patchOf(parts, ({ sourceId, name, key, checked }) => {
          const home: SourceMarks['home'] = { [homeKey(name)]: atHome ? 'home' : 'buy' }
          const mark = sources[sourceId]?.items?.[key]
          // 同じ献立でチェックした後に増えた分だけなら、買った分のチェックは残す
          const keep = !checked && (mark?.checked ?? 0) > (mark?.bought ?? 0)
          // 相手のチェックがまだ届いていなくても、後から届いたこちらが効くように、必ず外す
          return atHome && !keep
            ? { home, items: { [key]: { checked: deleteField() } } }
            : { home }
        }),
      )
    },

    async choose(picks) {
      const [{ sources = {}, choices = {} }, weeks, { same = SEED_SAME }] = await Promise.all([
        readShoppingDoc(),
        readWeeks(),
        readCatalog(),
      ])
      const { keyOf } = namesOf(same.groups, [])
      const chosen: Record<string, Record<string, Choice>> = {}
      for (const { slot, to } of picks) {
        const { sourceId, itemId, first } = slot
        const week = weeks.find((w) => sourceIdsIn(w).includes(sourceId))
        if (!week) throw new PlanError('この料理は、もう献立から外れています')
        if (isClosed(week)) throw new PlanError('終わった週は変更できません')
        const next = nextChoice(choices[sourceId]?.[itemId], first, to, sources[sourceId], keyOf)
        chosen[sourceId] = { ...chosen[sourceId], [itemId]: next }
      }
      if (picks.length > 0) sendShopping({ choices: chosen })
    },

    async addExtra(item) {
      const id = newId()
      const extra = {
        id,
        name: item.name.trim(),
        amount: item.amount.trim(),
        section: item.section,
        updatedAt: new Date().toISOString(),
        order: nextOrder(),
      }
      sendShopping({ extras: { [id]: extra } })
    },

    async setExtraChecked(extraId, checked) {
      sendShopping({
        extraChecks: { [extraId]: checked ? new Date().toISOString() : deleteField() },
      })
    },

    async removeExtra(extraId) {
      sendShopping({
        extras: { [extraId]: deleteField() },
        extraChecks: { [extraId]: deleteField() },
      })
    },

    async removeChecked({ parts, stapleIds, extraIds }) {
      const { sources = {}, extras = {}, extraChecks = {}, bought = {} } = await readShoppingDoc()
      const at = new Date().toISOString()
      const markOf = ({ sourceId, key }: Part) => sources[sourceId]?.items?.[key]
      // 押す直前に相手がチェックを外した行は、消さずに残す
      const removing = parts.filter((p) => markOf(p)?.checked !== undefined)
      const checkedExtras = extraIds.filter((id) => extraChecks[id] !== undefined)
      const pick = <T>(map: Record<string, T>, ids: string[]) =>
        Object.fromEntries(ids.flatMap((id) => (map[id] === undefined ? [] : [[id, map[id]]])))
      const before = {
        extras: pick(extras, checkedExtras),
        extraChecks: pick(extraChecks, checkedExtras),
        bought: pick(bought, stapleIds),
      }
      const cleared = Object.fromEntries(
        Object.entries(before).map(([name, map]) => [
          name,
          Object.fromEntries(Object.keys(map).map((id) => [id, deleteField()])),
        ]),
      )
      await sendSources(
        patchOf(removing, (part) => {
          const checked = markOf(part)!.checked!
          return {
            items: {
              [part.key]: {
                bought: checked,
                // チェックした後に増えた分がまだ残っていれば、それは買う物として残す
                ...(part.need - checked <= TINY && { done: { at, seen: part.seen, others: part.others } }),
              },
            },
          }
        }),
        cleared,
      )
      return () =>
        sendSources(
          patchOf(removing, (part) => ({
            items: {
              [part.key]: {
                bought: markOf(part)!.bought ?? deleteField(),
                done: markOf(part)!.done ?? deleteField(),
              },
            },
          })),
          before,
        )
    },

    async saveStaple(item, base) {
      const [staples, { same = SEED_SAME }] = await Promise.all([readStaples(), readCatalog()])
      if (base && !staples.some((s) => s.id === base.id)) {
        throw new PlanError('相手がこの常備品を削除しました。「やめる」で戻ってください')
      }
      const name = normalizeText(item.name)
      const fields = { name, amount: item.amount.trim(), section: item.section }
      const { heading } = item
      // 圏外で同じ名前が2つできていても、名前を変えなければ編集できる
      const { keyOf } = namesOf(same.groups, [])
      const twin = staples.find((s) => s.id !== base?.id && keyOf(s.name) === keyOf(name))
      if (name !== base?.name && twin) {
        throw new PlanError(
          twin.name === name
            ? `「${name}」は、もう登録されています`
            : `「${name}」と同じ物の「${twin.name}」が、もう登録されています`,
        )
      }
      const updatedAt = new Date().toISOString()
      if (!base) {
        const id = newId()
        sendStaples({
          items: { [id]: { id, ...fields, ...(heading && { heading }), updatedAt, order: nextOrder() } },
          states: { [id]: 'have' },
        })
        return
      }
      // 開いている間に相手が直した所を戻さないように、変えた項目だけを送る
      const changed: [string, unknown][] = Object.entries(fields).filter(
        ([key, value]) => base[key as keyof typeof fields] !== value,
      )
      if (base.heading !== heading) changed.push(['heading', heading ?? deleteField()])
      if (changed.length === 0) return
      sendStaples({ items: { [base.id]: { ...Object.fromEntries(changed), updatedAt } } })
    },

    async setStapleState(id, state) {
      sendStaples({ states: { [id]: state } })
    },

    async removeStaple(id) {
      sendStaples({ items: { [id]: deleteField() }, states: { [id]: deleteField() } })
    },

    async setStapleBought(id, bought) {
      const staple = (await readStaples()).find((s) => s.id === id)
      const record = (await readShoppingDoc()).bought?.[id]
      // 押す直前に相手が買っていたら、二重に記録しない
      if (bought && (!staple || staple.state === 'have')) return
      if (!bought && !record) return
      const batch = writeBatch(db)
      const mark =
        bought && staple
          ? {
              id,
              name: staple.name,
              amount: staple.amount,
              section: staple.section,
              from: staple.state,
            }
          : deleteField()
      batch.set(shoppingRef, { bought: { [id]: mark } } as object, { merge: true })
      // 買った後に登録を消した物は、印だけを外す
      if (staple) {
        const state = bought ? 'have' : record!.from
        batch.set(staplesRef, { states: { [id]: state } }, { merge: true })
      }
      send(batch.commit())
    },

    async saveRemnant(item, base) {
      const [doc, { same = SEED_SAME }] = await Promise.all([readRemnantsDoc(), readCatalog()])
      const remnants = fromRemnantsDoc(doc)
      if (base && !remnants.some((r) => r.id === base.id)) {
        throw new PlanError('相手がこの使いかけを「使い切った」にしました。「やめる」で戻ってください')
      }
      const fields = { name: normalizeText(item.name), note: item.note.trim() }
      const { name } = fields
      // 圏外で同じ物が2つできていても、名前を変えなければ編集できる
      const { keyOf } = namesOf(same.groups, [])
      const twin = remnants.find((r) => r.id !== base?.id && keyOf(r.name) === keyOf(name))
      if (name !== base?.name && twin) {
        throw new PlanError(
          `${twin.name === name ? '' : `「${name}」と同じ物の`}「${twin.name}」が、もう使いかけにあります。今ある物の残りを直してください`,
        )
      }
      const updatedAt = new Date().toISOString()
      if (!base) {
        const id = newId()
        sendRemnants({ [id]: { id, ...fields, updatedAt, order: nextOrder() } })
        return
      }
      // 開いている間に相手が直した所を戻さないように、変えた項目だけを送る
      const changed = Object.entries(fields).filter(
        ([key, value]) => base[key as keyof typeof fields] !== value,
      )
      if (changed.length === 0) return
      sendRemnants({ [base.id]: { ...Object.fromEntries(changed), updatedAt } })
    },

    async useUpRemnant(id) {
      const before = (await readRemnantsDoc()).items?.[id]
      // 押す直前に相手が使い切っていたら、戻しても復活させない
      if (before?.order === undefined) return async () => {}
      sendRemnants({ [id]: deleteField() })
      return async () => sendRemnants({ [id]: before })
    },

    moveSection(id, step) {
      return transact(async (_tx, catalog) => {
        const order = moveInOrder(completeSectionOrder(catalog.sectionOrder?.order), id, step)
        const sectionOrder = { order, updatedAt: new Date().toISOString() }
        return { result: undefined, next: { ...catalog, sectionOrder } }
      })
    },

    saveWeight(weight, base) {
      return transact(async (_tx, catalog) => {
        const weights = catalog.weights ?? SEED_WEIGHTS
        if (base && !weights.some((w) => w.name === base.name)) {
          throw new PlanError('相手がこの目安を削除したか、名前を変えました。「やめる」で戻ってください')
        }
        const { keyOf } = namesOf((catalog.same ?? SEED_SAME).groups, [])
        const twin = weights.find(
          (w) => w.name !== base?.name && keyOf(w.name) === keyOf(weight.name),
        )
        if (weight.name !== base?.name && twin) {
          throw new PlanError(`「${twin.name}」の目安は、もう登録されています`)
        }
        const next = base
          ? weights.map((w) => (w.name === base.name ? weight : w))
          : [...weights, weight]
        return { result: undefined, next: { ...catalog, weights: next } }
      })
    },

    removeWeight(name) {
      return transact(async (_tx, catalog) => {
        const weights = (catalog.weights ?? SEED_WEIGHTS).filter((w) => w.name !== name)
        return { result: undefined, next: { ...catalog, weights } }
      })
    },

    saveGroup(input, base, merge) {
      return changeSame((same) => {
        const rest = base ? withoutGroup(same, base) : same.groups
        const others = groupsWith(rest, input)
        const other = others[0]
        if (other && !merge) {
          const { names } = other
          throw new PlanError(`別の組（${names.join('、')}）に入っている名前があります`)
        }
        const names = tidyNames([...input, ...others.flatMap((g) => g.names)])
        if (names.length < 2) throw new PlanError('名前を2つ以上入れてください')
        const kept = rest.filter((g) => !others.includes(g))
        const place = base ? same.groups.findIndex((g) => isSameGroup(g, base)) : 0
        kept.splice(place, 0, { names })
        return { ...same, groups: kept }
      })
    },

    removeGroup(group) {
      return changeSame((same) => ({ ...same, groups: withoutGroup(same, group) }))
    },

    answerQuestion(id, isSame) {
      return changeSame((same) => {
        const next = answer(same, id, isSame)
        if (!next) throw new PlanError('相手が先に答えたので、もう答えなくて大丈夫です')
        return next
      })
    },

    async rememberWeek(weekId) {
      const week = (await readWeeks()).find((w) => w.id === weekId)
      if (week && !isFinished(week, getToday())) {
        lastWeek.set({ weekId, updatedAt: new Date().toISOString() })
      }
    },

    async exportAll() {
      const [catalog, weeks, staples, remnantsDoc, marks] = await Promise.all([
        readCatalog(),
        readWeeks(),
        readStaples(),
        readRemnantsDoc(),
        readShoppingDoc(),
      ])
      const { dishes, ingredients, sectionOrder, weights = SEED_WEIGHTS, same = SEED_SAME } = catalog
      const last = lastWeek.get()
      const settings: Setting[] = []
      if (sectionOrder) settings.push({ id: 'sectionOrder', ...sectionOrder })
      if (last) settings.push({ id: 'lastWeek', ...last })
      const shopping = fromShoppingDoc(marks)
      const remnants = fromRemnantsDoc(remnantsDoc)
      return { dishes, ingredients, weeks, settings, staples, shopping, weights, same, remnants }
    },

    async replaceAll({ dishes, ingredients, weeks, settings, staples, shopping, weights, same, remnants }) {
      const order = settings.find((s) => s.id === 'sectionOrder')
      const last = settings.find((s) => s.id === 'lastWeek')
      const now = new Date().toISOString()
      await transact(async (tx, old, rev) => {
        const kept = new Set(weeks.map((w) => w.id))
        for (const { id } of old.weeks) if (!kept.has(id)) tx.delete(weekRef(id))
        for (const week of weeks) tx.set(weekRef(week.id), clean({ ...week, rev }))
        tx.set(shoppingRef, clean({ ...toShoppingDoc(shopping ?? EMPTY_SHOPPING, now), rev }))
        // 常備品に対応する前のファイルなら、今の常備品をそのまま残す
        if (staples) tx.set(staplesRef, toStaplesDoc(staples))
        // 使いかけも同じ
        if (remnants) tx.set(remnantsRef, toRemnantsDoc(remnants))
        const next: Catalog = {
          ops: old.ops,
          dishes,
          ingredients,
          weeks: weeks.map((week) => entryOf(week, rev)),
          shoppingRev: rev,
        }
        // 目安に対応する前のファイルなら、今の目安をそのまま残す
        const current = weights ?? old.weights
        if (current) next.weights = current
        const currentSame = same ?? old.same
        if (currentSame) next.same = currentSame
        if (order) next.sectionOrder = { order: order.order, updatedAt: order.updatedAt }
        return { result: undefined, next }
      })
      lastWeek.set(last && { weekId: last.weekId, updatedAt: last.updatedAt })
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    status: () => ({ offline, unsent: sending > 0 || unsent }),

    close,
  }
}
