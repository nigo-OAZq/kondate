import { formatQuantity } from './dishForm'
import { homeKey, itemKey, nameOf } from './itemKey'
import { namesOf } from './sameNames'
import { joinNames, resolveItem, setKey, stockedKeys, type Slot } from './choices'
import {
  SECTIONS,
  type Dish,
  type Ingredient,
  type SameNames,
  type SectionId,
  type Shopping,
  type Staple,
  type Week,
  type Weight,
} from './types'
import { convertUnit, weightsByKey } from './weights'
import { batchesOf, candidatesOf, isFinished, weekDates, weekEnd } from './week'

/** 材料をそろえる期間。片方だけでもよい */
export interface Period {
  from?: string
  to?: string
}

/** 材料を買う元になる、献立の1品か作り置き1つ */
export interface Source {
  id: string
  dishId: string
  /** その週の最後の日 */
  until: string
}

/** 1行のうち、1つの献立の分 */
export interface Part {
  sourceId: string
  until: string
  /** 印に使う材料名。料理に書いた名前か、直す前の書き方 */
  name: string
  /** 印を付ける材料。itemKey の値 */
  key: string
  /** その献立の、同じ印の材料で要る量の全部。「適量」なら1 */
  need: number
  /** この行に出す量。料理に登録した単位のまま */
  amount: number
  checked: boolean
  /** この量を計算した料理の updatedAt */
  seen: string
  /** 同じ料理の、同じ物で書き方か単位が違う材料。itemKey の値 */
  others: string[]
  /** 「どちらでもいい」候補のある材料なら、その候補と、選んだ物 */
  slots: Slot[]
}

/** 献立から計算した、買い物リストの1行。チェックした後に増えた分は、別の行になる */
export interface ShoppingRow {
  key: string
  name: string
  section: SectionId
  /** null は、数字のない「適量」の行。grams は、グラムを個数に直した分があるときの、全部の重さ */
  measure: { unit: string; amount: number; grams?: number } | null
  checked: boolean
  /** 同じ材料をチェックした後に、増えた分か */
  added: boolean
  parts: Part[]
  /** まだ決めていない行で、家にある常備品の名前 */
  stocked?: string[]
  /** まだ決めていない行の、全部の候補の名前 */
  options?: string[]
}

export const EMPTY_SHOPPING: Shopping = { sources: {}, extras: [], bought: [], choices: {} }

/** 今日の時点で効いている期間。終わりの日が過ぎたら undefined（全部）に戻る */
export function activePeriod(period: Period | undefined, today: string): Period | undefined {
  if (!period || (period.to && period.to < today)) return undefined
  const { to } = period
  const from = period.from && period.from > today ? period.from : undefined
  return from || to ? { from, to } : undefined
}

/** 期間にできない理由。問題なければ null */
export function periodProblem({ from, to }: Period, today: string): string | null {
  if (!from && !to) return '「いつから」か「いつまで」を選んでください'
  if (to && to < today) return '「いつまで」は、今日か、今日より後の日にしてください'
  if (from && to && to < from) return '「いつまで」は、「いつから」と同じ日か、後の日にしてください'
  return null
}

/**
 * 買い物リストに載せる献立。今日より前の献立と、7日間から外れた日の献立は載せない。
 * 作り置きと、副菜・汁物の候補は日付がないので、終わっていない週の分を、期間がその週と1日でも重なれば載せる。
 */
export function sourcesOf(weeks: Week[], today: string, period?: Period): Source[] {
  const from = period?.from && period.from > today ? period.from : today
  const isWithin = (first: string, last: string) =>
    last >= from && (!period?.to || first <= period.to)
  return weeks
    .filter((w) => !isFinished(w, today))
    .flatMap((week) => {
      const until = weekEnd(week.startDate)
      const dates = weekDates(week.startDate)
      return [
        ...week.meals.filter((m) => dates.includes(m.date) && isWithin(m.date, m.date)),
        ...[...batchesOf(week), ...candidatesOf(week)].filter(() =>
          isWithin(week.startDate, until),
        ),
      ].map(({ id, dishId }) => ({ id, dishId, until }))
    })
}

/** 1/3 を足し合わせたときなどの計算の誤差は、残っていることにしない */
export const TINY = 1e-6

/**
 * 献立の材料を、登録した分量のまま合算し、買う物と「家にある物」に分ける。
 * 足すのは名前と単位が両方同じものだけ。書き方が違っても、同じ物なら同じ名前とみなす。ただし、目安の重さがある材料は、グラムを個数に直して足す。
 * 印は料理に書いた（直す前の）名前と単位のまま持つので、後で目安や「同じ物」を変えても残る。買って消した分は入れない。
 * 同じ名前の常備品が「ある」なら、自動で「家にある物」に入れる。チェックした分は動かさない。
 */
export function buildRows(
  sources: Source[],
  {
    dishes,
    ingredients,
    weights,
    same: { groups },
  }: {
    dishes: Dish[]
    ingredients: Ingredient[]
    weights: Weight[]
    same: Pick<SameNames, 'groups'>
  },
  shopping: Shopping,
  staples: Staple[],
): { listed: ShoppingRow[]; home: ShoppingRow[] } {
  const dishById = new Map(dishes.map((d) => [d.id, d]))
  const ingredientById = new Map(ingredients.map((i) => [i.id, i]))
  const names = namesOf(groups, ingredients)
  const weightByKey = weightsByKey(weights, names)
  // 圏外で同じ名前が2つ登録されたときは、どちらかが足りなければ買う
  const stocked = stockedKeys(staples, names)
  /** まだ決めていない材料の、行に出す名前と売り場。候補の顔ぶれが同じなら、先に出てきた料理の順にそろえる */
  const undecided = new Map<string, { label: string; section: SectionId; stocked: string[]; options: string[] }>()

  const checkedRows = new Map<string, ShoppingRow>()
  const openRows = new Map<string, ShoppingRow>()
  const homeRows = new Map<string, ShoppingRow>()

  for (const source of sources) {
    const marks = shopping.sources[source.id]
    const dish = dishById.get(source.dishId)
    if (!dish) continue
    const seen = dish.updatedAt
    const items = dish.items.flatMap((item) => {
      const ingredient = ingredientById.get(item.ingredientId)
      if (!ingredient) return []
      const { use, mark, slot } = resolveItem(item, ingredient, source.id, shopping.choices, names, stocked)
      const section = names.sectionOf(use.name) ?? use.section
      let group = names.keyOf(use.name)
      if (slot && slot.chosen === null) {
        group = `?${setKey(slot.options)}`
        if (!undecided.has(group)) {
          const options = slot.options.map((o) => names.labelOf(o.name))
          undecided.set(group, {
            label: joinNames(options),
            options,
            section,
            stocked: slot.options.filter((o) => o.stocked).map((o) => names.labelOf(o.name)),
          })
        }
      }
      return [{ quantity: item.quantity, name: use.name, markName: mark, section, group, slot }]
    })
    const needs = new Map<
      string,
      {
        name: string
        section: SectionId
        /** 同じ材料か、同じ顔ぶれの候補なら、同じ値 */
        group: string
        markName: string
        key: string
        unit: string | null
        need: number
        slots: Slot[]
      }
    >()
    /** 印ごとの、要る量の全部。組を外すと、1つの印を別の材料どうしで分けることがある */
    const totals = new Map<string, number>()
    for (const item of items) {
      const { quantity, name, section, group, markName, slot } = item
      const unit = quantity.kind === 'number' ? quantity.unit : null
      const key = itemKey(markName, unit)
      const id = JSON.stringify([group, key])
      const add = (before = 0) => (quantity.kind === 'number' ? before + quantity.value : 1)
      const before = needs.get(id)
      needs.set(id, {
        name,
        section,
        group,
        markName,
        key,
        unit,
        need: add(before?.need),
        slots: [...(before?.slots ?? []), ...(slot ? [slot] : [])],
      })
      totals.set(key, add(totals.get(key)))
    }
    /** この献立の、その名前の材料に付けた印。単位は問わない */
    const units = (name: string) =>
      Object.entries(marks?.items ?? {}).filter(([k]) => nameOf(k) === name)
    const used = new Map<string, number>()
    for (const { name, section, group, markName, key, unit, need, slots } of needs.values()) {
      const open = undecided.get(group)
      const label = open?.label ?? names.labelOf(name)
      const mark = marks?.items[key]
      const others = [...needs.values()]
        .filter((n) => n.markName === markName || n.group === group)
        .flatMap((n) => (n.key === key ? [] : [n.key]))
      // 印の量は、分け合う材料に先頭から割り当てる
      const start = unit === null ? 0 : (used.get(key) ?? 0)
      used.set(key, start + need)
      const share = (amount = 0) => Math.min(need, Math.max(0, amount - start))
      // 単位を変えても、買って消した材料なら出さない
      const settled = units(markName).some(
        ([k, { done }]) =>
          done &&
          (k === key || !done.others.includes(key)) &&
          // 先に料理が変わっていたことを知らずに消したときは、残りを出す
          !(seen !== done.seen && seen < done.at),
      )
      if (settled) continue
      const bought = share(mark?.bought)
      const checked = Math.max(bought, share(mark?.checked))
      const put = (rows: Map<string, ShoppingRow>, amount: number, isChecked: boolean) => {
        if (amount <= TINY) return
        const weight = weightByKey.get(group)
        const shown = unit === null ? null : convertUnit(unit, weight)
        // 「豚肉か牛肉」という名前の普通の材料とは、別の行にする
        const rowKey = `${open ? '?' : ''}${itemKey(label, shown && shown.unit)}`
        const row = rows.get(rowKey) ?? {
          key: rowKey,
          name: label,
          section: open?.section ?? section,
          measure: shown && { unit: shown.unit, amount: 0 },
          checked: isChecked,
          added: false,
          parts: [],
          ...(open && { stocked: open.stocked, options: open.options }),
        }
        if (row.measure && shown) {
          row.measure.amount += amount * shown.rate
          // 1つでもグラムから直した分があれば、個数で入れた分も重さに直して一緒に出す
          if (shown.fromGrams) row.measure.grams = 0
          if (weight && row.measure.grams !== undefined) {
            row.measure.grams = row.measure.amount * weight.grams
          }
        }
        const { id: sourceId, until } = source
        row.parts.push({ sourceId, until, name: markName, key, need: totals.get(key)!, amount, checked: isChecked, seen, others, slots })
        rows.set(rowKey, row)
      }
      const choice = marks?.home[homeKey(markName)]
      const atHome = choice === 'home' || (choice !== 'buy' && (open ? open.stocked.length > 0 : stocked.has(group)))
      put(checkedRows, checked - bought, true)
      put(atHome ? homeRows : openRows, need - checked, false)
    }
  }

  for (const [key, row] of openRows) {
    if (checkedRows.has(key)) openRows.set(key, { ...row, key: `${key}+`, added: true })
  }
  return {
    listed: [...checkedRows.values(), ...openRows.values()].sort(byName),
    home: [...homeRows.values()].sort(byName),
  }
}

/** 献立を変えても行の位置が大きく動かないように、名前順にする。「適量」は同じ材料の最後 */
const byName = (a: ShoppingRow, b: ShoppingRow) =>
  a.name.localeCompare(b.name, 'ja') ||
  Number(!a.measure) - Number(!b.measure) ||
  (a.measure?.unit ?? '').localeCompare(b.measure?.unit ?? '', 'ja') ||
  Number(a.added) - Number(b.added)

/**
 * 押した行を「家にある」にするときに、印を付ける分。
 * 同じ材料なら、単位違いや「適量」の行もまとめる。ほかの行でもう買った（チェックした）分は動かさない。
 */
export const partsToSetAside = (pressed: ShoppingRow, listed: ShoppingRow[]): Part[] =>
  listed
    .filter((r) => r === pressed || (r.name === pressed.name && !r.checked))
    .flatMap((r) => r.parts)

/** 表示するときだけ、小数第2位までに四捨五入する */
export function formatLine({ measure }: Pick<ShoppingRow, 'measure'>): string {
  if (!measure) return '適量'
  const { amount, unit, grams } = measure
  const count = formatAmount(amount, unit)
  return grams === undefined ? count : `約${count}（${formatAmount(grams, 'g')}）`
}

function formatAmount(amount: number, unit: string): string {
  // 1.005 のような数が、計算の誤差で切り捨てられないようにしてから丸める
  const rounded = Math.round(Number((amount * 100).toPrecision(12))) / 100
  return formatQuantity({ kind: 'number', value: rounded === 0 ? 0.01 : rounded, unit })
}

/** 保存されている順番を、今ある売り場だけの過不足のない並びにする */
export function completeSectionOrder(saved: readonly string[] = []): SectionId[] {
  const all: SectionId[] = SECTIONS.map((s) => s.id)
  const known = saved.filter((id): id is SectionId => (all as string[]).includes(id))
  return [...new Set([...known, ...all])]
}

/** 売り場を1つ上（-1）か下（1）へ動かす。端なら動かさない */
export function moveInOrder(order: SectionId[], id: SectionId, step: -1 | 1): SectionId[] {
  const from = order.indexOf(id)
  const to = from + step
  if (from < 0 || to < 0 || to >= order.length) return order
  const next = [...order]
  next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}
