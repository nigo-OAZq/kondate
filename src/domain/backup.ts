import { isDishKind } from './kinds'
import { isLink } from './link'
import { foldKana } from './sameNames'
import { itemKey } from './itemKey'
import { STAPLE_STATES } from './staples'
import { SECTIONS, type AllData } from './types'
import { isValidDate } from './week'

const APP = 'kondate'
/**
 * 2 で作り置き、3 で常備品を追加し、4 で人数をなくし、5 で買い物リストを1つにし、
 * 6 で目安の重さ、7 で料理の区分、リンク、メモと、副菜・汁物の候補、8 で「同じ物」、9 で「どちらでもいい」材料、10 で使いかけを追加した。
 * 前のファイルも読める。ただし、週ごとだったころの買い物リストの印は捨てる
 */
const FORMAT = 10

export interface Backup {
  app: typeof APP
  format: number
  exportedAt: string
  data: AllData
}

/** そのまま画面に出せる理由を持つエラー */
export class BackupError extends Error {}

export function toBackupText(data: AllData, now = new Date()): string {
  const backup: Backup = { app: APP, format: FORMAT, exportedAt: now.toISOString(), data }
  return JSON.stringify(backup)
}

type Fields = Record<string, unknown>

const isObject = (v: unknown): v is Fields =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string'
const isFilled = (v: unknown): v is string => isText(v) && v !== ''
const isAmount = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0
const isDay = (v: unknown) => isText(v) && isValidDate(v)
const isSection = (v: unknown) => SECTIONS.some((s) => s.id === v)
/** 人数の設定があったころの名残。なくてもよい */
const isServings = (v: unknown) =>
  v === undefined || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 99)

/** 全部の要素が条件に合う配列か */
const isListOf = (v: unknown, check: (item: Fields) => boolean): v is Fields[] =>
  Array.isArray(v) && v.every((item) => isObject(item) && check(item))

const isUnique = (items: Fields[], key: string) =>
  new Set(items.map((i) => i[key])).size === items.length

const isQuantity = (v: unknown) =>
  isObject(v) &&
  (v.kind === 'number' ? isAmount(v.value) && isText(v.unit) : v.kind === 'text' && isFilled(v.text))

/** 料理と材料の組。料理が使う材料は、必ず中にそろっていること */
function isMaterials(dishes: unknown, ingredients: unknown): boolean {
  if (
    !isListOf(
      ingredients,
      (i) => isFilled(i.id) && isFilled(i.name) && isSection(i.section) && isText(i.updatedAt),
    ) ||
    !isUnique(ingredients, 'id') ||
    !isUnique(ingredients, 'name')
  ) {
    return false
  }
  const ids = new Set(ingredients.map((i) => i.id))
  return (
    isListOf(
      dishes,
      (d) =>
        isFilled(d.id) &&
        isFilled(d.name) &&
        (d.kind === undefined || isDishKind(d.kind)) &&
        (d.url === undefined || isLink(d.url)) &&
        (d.memo === undefined || isText(d.memo)) &&
        isServings(d.servings) &&
        isText(d.createdAt) &&
        isText(d.updatedAt) &&
        isListOf(
          d.items,
          (i) => isFilled(i.id) && ids.has(i.ingredientId) &&
            isQuantity(i.quantity) &&
            (i.markName === undefined || isFilled(i.markName)) &&
            (i.others === undefined ||
              isListOf(
                i.others,
                (o) => isFilled(o.name) && isSection(o.section),
              )),
        ),
    ) && isUnique(dishes, 'id')
  )
}

const isGoods = (v: Fields) =>
  isFilled(v.id) && isFilled(v.name) && isText(v.amount) && isSection(v.section)

const isStaples = (v: unknown) =>
  isListOf(
    v,
    (s) =>
      isGoods(s) &&
      STAPLE_STATES.some(({ id }) => id === s.state) &&
      isText(s.updatedAt) &&
      // 知らない見出しは自動として扱うので、読み込みは止めない
      (s.heading === undefined || isText(s.heading)),
  ) && isUnique(v, 'id')

const isRemnants = (v: unknown) =>
  isListOf(v, (r) => isFilled(r.id) && isFilled(r.name) && isText(r.note) && isText(r.updatedAt)) &&
  isUnique(v, 'id')

const isMark = (v: unknown) =>
  isObject(v) &&
  [v.checked, v.bought].every((n) => n === undefined || isAmount(n)) &&
  (v.done === undefined || (isObject(v.done) && isText(v.done.at) &&
      isText(v.done.seen) &&
      Array.isArray(v.done.others) &&
      v.done.others.every(isText)))

const isItemKey = (key: string) => {
  try {
    const [name, unit] = JSON.parse(key.slice(1))
    return key === itemKey(name, unit) && isFilled(name) && (unit === null || isText(unit))
  } catch {
    return false
  }
}

const isSourceMarks = (v: unknown) =>
  isObject(v) &&
  isText(v.until) &&
  isObject(v.items) &&
  Object.keys(v.items).every(isItemKey) &&
  Object.values(v.items).every(isMark) &&
  isObject(v.home) &&
  Object.values(v.home).every((h) => h === 'home' || h === 'buy')

const isWeights = (v: unknown) =>
  isListOf(v, (w) => isFilled(w.name) && isFilled(w.unit) && isAmount(w.grams)) &&
  isUnique(v, 'name')

/** 1つの名前が2つの組に入っていると、何と同じ物か決まらない */
const isSame = (v: unknown) => {
  if (!isObject(v) || !Array.isArray(v.answered) || !v.answered.every(isText)) return false
  const isNames = (names: unknown): names is string[] =>
    Array.isArray(names) && names.length >= 2 && names.every(isFilled)
  if (!isListOf(v.groups, (g) => isNames(g.names))) return false
  const folded = v.groups.flatMap((g) => [...new Set((g.names as string[]).map(foldKana))])
  return new Set(folded).size === folded.length
}

const isChoices = (v: unknown) =>
  isObject(v) &&
  Object.values(v).every(
    (items) =>
      isObject(items) &&
      Object.values(items).every(
        (c) =>
          isObject(c) &&
          (c.to === null || isFilled(c.to)) &&
          isFilled(c.mark) &&
          isListOf(c.was, (w) => isFilled(w.to) && isFilled(w.mark)),
      ),
  )

const isShopping = (v: unknown) =>
  isObject(v) &&
  isObject(v.sources) &&
  Object.values(v.sources).every(isSourceMarks) &&
  isListOf(
    v.extras,
    (e) =>
      isFilled(e.id) &&
      isFilled(e.name) &&
      isText(e.amount) &&
      isSection(e.section) &&
      typeof e.checked === 'boolean' &&
      isText(e.updatedAt),
  ) &&
  isUnique(v.extras, 'id') &&
  (v.choices === undefined || isChoices(v.choices)) &&
  isListOf(v.bought, (b) => isGoods(b) && (b.from === 'low' || b.from === 'out')) &&
  isUnique(v.bought, 'id')

/** 前の週の作り置きも献立に入るので、週の一覧全体で照らし合わせる */
function isWeeks(weeks: unknown, dishes: Fields[]): boolean {
  if (!isListOf(weeks, (w) => w.batches === undefined || isListOf(w.batches, () => true))) {
    return false
  }
  const batches = weeks.flatMap((w) => (w.batches ?? []) as Fields[])
  const batchIds = new Set(batches.map((b) => b.id))
  return (
    isUnique(batches, 'id') &&
    isUnique(weeks, 'id') &&
    isUnique(weeks, 'startDate') &&
    weeks.every((w) => isWeek(w, dishes, batchIds))
  )
}

function isWeek(week: Fields, dishes: Fields[], batchIds: Set<unknown>): boolean {
  const { snapshot } = week
  if (snapshot !== undefined) {
    if (!isObject(snapshot) || !isMaterials(snapshot.dishes, snapshot.ingredients)) return false
  }
  const known = new Set([...dishes, ...((snapshot?.dishes ?? []) as Fields[])].map((d) => d.id))
  return (
    isFilled(week.id) &&
    isDay(week.startDate) &&
    isText(week.createdAt) &&
    isText(week.updatedAt) &&
    isListOf(
      week.meals,
      (m) => isFilled(m.id) && isDay(m.date) && known.has(m.dishId) && isServings(m.servings),
    ) &&
    isUnique(week.meals, 'id') &&
    (week.batches === undefined ||
      (isListOf(
        week.batches,
        (b) =>
          isFilled(b.id) &&
          known.has(b.dishId) &&
          typeof b.eaten === 'boolean' &&
          isText(b.updatedAt),
      ) &&
        isUnique(week.batches, 'dishId'))) &&
    (week.batchMeals === undefined ||
      (isListOf(
        week.batchMeals,
        (m) => isFilled(m.id) && isDay(m.date) && batchIds.has(m.batchId),
      ) &&
        isUnique(week.batchMeals, 'id'))) &&
    (week.candidates === undefined ||
      (isListOf(week.candidates, (c) => isFilled(c.id) && known.has(c.dishId)) &&
        isUnique([...week.candidates, ...week.meals], 'id')))
  )
}

const isSetting = (s: Fields) =>
  isText(s.updatedAt) &&
  (s.id === 'sectionOrder'
    ? Array.isArray(s.order) && s.order.every(isSection)
    : s.id === 'lastWeek' && isFilled(s.weekId))

/** ファイルの中身を調べる。少しでもおかしければ BackupError を投げ、何も読み込ませない */
export function parseBackup(text: string): Backup {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    file = undefined
  }
  if (!isObject(file) || file.app !== APP) {
    throw new BackupError('このアプリで書き出したファイルではありません')
  }
  if (typeof file.format === 'number' && file.format > FORMAT) {
    throw new BackupError('新しい版のアプリで書き出したファイルです。先にアプリを新しくしてください')
  }
  const { data } = file
  if (
    ![1, 2, 3, 4, 5, 6, 7, 8, 9, FORMAT].includes(file.format as number) ||
    !isText(file.exportedAt) ||
    Number.isNaN(Date.parse(file.exportedAt)) ||
    !isObject(data) ||
    !isMaterials(data.dishes, data.ingredients) ||
    !isWeeks(data.weeks, data.dishes as Fields[]) ||
    !isListOf(data.settings, isSetting) ||
    !isUnique(data.settings, 'id') ||
    !(data.staples === undefined ? (file.format as number) < 3 : isStaples(data.staples)) ||
    !(data.shopping === undefined ? (file.format as number) < 5 : isShopping(data.shopping)) ||
    !(data.weights === undefined ? (file.format as number) < 6 : isWeights(data.weights)) ||
    !(data.same === undefined ? (file.format as number) < 8 : isSame(data.same)) ||
    !(data.remnants === undefined ? (file.format as number) < 10 : isRemnants(data.remnants))
  ) {
    throw new BackupError('ファイルが壊れているため、読み込めません')
  }
  const weeks = (data.weeks as Fields[]).map(({ shopping: _shopping, ...week }) => week)
  return { ...file, data: { ...data, weeks } } as unknown as Backup
}
