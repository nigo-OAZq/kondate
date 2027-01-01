import { homeKey, nameOf } from './itemKey'
import type { Names } from './sameNames'
import { needsBuying } from './staples'
import type {
  Choice,
  Dish,
  DishItem,
  Ingredient,
  OtherName,
  Shopping,
  SourceMarks,
  Staple,
} from './types'

/** 1つの材料に持てる候補の数。初めの1つも含む */
export const MAX_OPTIONS = 5

/** 「どちらでもいい」候補の1つ */
export interface Option {
  /** 料理に書いた名前 */
  name: string
  /** 同じ物なら、同じ値になる */
  key: string
  /** 同じ物の常備品が「ある」か */
  stocked: boolean
}

/** 献立の1品の、候補のある材料1つ */
export interface Slot {
  /** 献立の1品か、作り置き、副菜・汁物の候補のID */
  sourceId: string
  /** DishItem の id */
  itemId: string
  /** 料理に書いた順。同じ物は1つにまとめてある */
  options: Option[]
  /** 一度も選んでいないときに、印に使う名前 */
  first: string
  /** 選んだ候補の key。まだ決めていなければ null */
  chosen: string | null
}

/** 料理に書いた名前の、全部の候補。同じ物は1つにまとめる。候補がなければ1つだけ */
export function namesIn(
  item: DishItem,
  ingredientById: Map<string, Pick<Ingredient, 'name'>>,
  names: Pick<Names, 'keyOf'>,
): string[] {
  const all = [ingredientById.get(item.ingredientId)?.name ?? '', ...(item.others ?? []).map((o) => o.name)]
  const keys = all.map(names.keyOf)
  return all.filter((_, i) => keys.indexOf(keys[i]!) === i)
}

export const joinNames = (names: string[]) => names.join('か')

/** 家にある常備品。同じ名前が2つあって、どちらかが足りなければ、ないとみなす */
export function stockedKeys(staples: Staple[], names: Names): Set<string> {
  const stocked = new Set(staples.filter((s) => !needsBuying(s)).map((s) => names.keyOf(s.name)))
  for (const s of staples) if (needsBuying(s)) stocked.delete(names.keyOf(s.name))
  return stocked
}

/**
 * その献立で使う材料と、印に使う名前。候補を選んでいればその材料、決めていなければ1つ目。
 * 候補どうしが全部「同じ物」になっていれば、普通の材料として扱う（slot がない）。
 */
export function resolveItem(
  item: DishItem,
  ingredient: Pick<Ingredient, 'name' | 'section'>,
  sourceId: string,
  choices: Shopping['choices'],
  names: Names,
  stocked: Set<string>,
): { use: OtherName; mark: string; slot?: Slot } {
  const all: OtherName[] = [ingredient, ...(item.others ?? [])]
  const first = item.markName ?? ingredient.name
  const choice = choices?.[sourceId]?.[item.id]
  const mark = choice?.mark ?? first
  const byKey = new Map<string, OtherName>()
  for (const option of all) {
    const key = names.keyOf(option.name)
    if (!byKey.has(key)) byKey.set(key, option)
  }
  const wanted = typeof choice?.to === 'string' ? names.keyOf(choice.to) : null
  const picked = wanted === null ? undefined : byKey.get(wanted)
  const use = picked ?? all[0]!
  if (byKey.size < 2) return { use, mark }
  const options = [...byKey].map(([key, { name }]) => ({ name, key, stocked: stocked.has(key) }))
  return {
    use,
    mark,
    slot: { sourceId, itemId: item.id, options, first, chosen: picked ? wanted : null },
  }
}

/** その名前に、チェックや「家にある」などの印が付いているか */
const isMarked = (marks: Partial<SourceMarks> | undefined, name: string) =>
  !!marks?.home?.[homeKey(name)] || isBought(marks, name)

/** その名前の材料を、チェックしたか買って消したか */
const isBought = (marks: Partial<SourceMarks> | undefined, name: string) =>
  Object.entries(marks?.items ?? {}).some(
    ([key, m]) => nameOf(key) === name && !!(m.checked || m.bought || m.done),
  )

/**
 * 選び直した後の記録。to は料理に書いた名前で、null なら「まだ決めない」。
 * 「まだ決めない」との間では同じ印を使い続け、別の候補へ変えたときだけ、新しい印にする
 */
export function nextChoice(
  now: Choice | undefined,
  first: string,
  to: string | null,
  marks: Partial<SourceMarks> | undefined,
  keyOf: Names['keyOf'],
): Choice {
  const { to: from, mark, was } = now ?? { to: null, mark: first, was: [] }
  const isSame = (a: string, b: string) => keyOf(a) === keyOf(b)
  if (to === null || (from !== null && isSame(from, to))) return { to, mark, was }
  const before = was.find((w) => isSame(w.to, to))
  if (from === null) {
    // 前に買った候補へ、「まだ決めない」を挟んで戻したとき
    const isBack = before && isMarked(marks, before.mark) && !isMarked(marks, mark)
    return { to, mark: isBack ? before.mark : mark, was }
  }
  const kept = [...was.filter((w) => !isSame(w.to, from) && !isSame(w.to, to)), { to: from, mark }]
  return { to, mark: before && before.mark !== mark ? before.mark : newMark(first, to, [mark, ...was.map((w) => w.mark)], marks), was: kept }
}

/** まだ使っていない印の名前。2人が圏外で同じ候補を選んだときに同じ印になるように、でたらめな値にはしない */
function newMark(
  first: string,
  to: string,
  used: string[],
  marks: Partial<SourceMarks> | undefined,
): string {
  const base = `${first}→${to}`
  let mark = base
  for (let n = 2; used.includes(mark) || isMarked(marks, mark); n++) mark = `${base} ${n}`
  return mark
}

/** 選んでいた候補が料理からなくなったときの記録。買ったのは別の物なので、印は引き継がない */
export function choiceWithout(
  now: Choice,
  first: string,
  marks: Partial<SourceMarks> | undefined,
): Choice {
  const { mark, was } = now
  const used = [mark, ...was.map((w) => w.mark)]
  return { to: null, mark: isMarked(marks, mark) ? newMark(first, '', used, marks) : mark, was }
}

/** 献立の1品の、候補のある材料を全部挙げる */
export function slotsOf(
  sourceId: string,
  dish: Dish,
  ingredients: Ingredient[],
  choices: Shopping['choices'],
  names: Names,
  stocked: Set<string>,
): Slot[] {
  const byId = new Map(ingredients.map((i) => [i.id, i]))
  return dish.items.flatMap((item) => {
    const ingredient = byId.get(item.ingredientId)
    const slot =
      ingredient && resolveItem(item, ingredient, sourceId, choices, names, stocked).slot
    return slot ? [slot] : []
  })
}

/** 候補の顔ぶれが同じ材料をまとめた物。画面では、これを1つの選ぶ所にする */
export interface SlotGroup {
  key: string
  options: Pick<Option, 'key' | 'name' | 'stocked'>[]
  /** 選んだ候補の key。決めていなければ null、献立によって違えば undefined */
  chosen: string | null | undefined
  slots: Slot[]
}

/** 候補の顔ぶれ。書いた順番は問わない */
export const setKey = (options: Pick<Option, 'key'>[]) =>
  JSON.stringify(options.map((o) => o.key).sort())

export function groupSlots(slots: Slot[]): SlotGroup[] {
  const groups = new Map<string, SlotGroup>()
  for (const slot of slots) {
    const key = setKey(slot.options)
    const group = groups.get(key)
    if (!group) groups.set(key, { key, options: slot.options, chosen: slot.chosen, slots: [slot] })
    else {
      group.slots.push(slot)
      if (group.chosen !== slot.chosen) group.chosen = undefined
    }
  }
  return [...groups.values()]
}

/** 選ぶ操作。to は料理に書いた名前で、null なら「まだ決めない」 */
export interface ChoicePick {
  slot: Slot
  to: string | null
}

export const picksOf = (group: SlotGroup, key: string | null): ChoicePick[] =>
  group.slots.map((slot) => ({ slot, to: slot.options.find((o) => o.key === key)?.name ?? null }))

/** 候補の名前は、古い版のアプリが使っていない材料とみなして、一覧から消すことがある。なくなっていれば補う */
export function withOthers(dishes: Dish[], ingredients: Ingredient[]): Ingredient[] {
  const known = new Set(ingredients.map((i) => i.name))
  const missing: Ingredient[] = []
  for (const { items, updatedAt } of dishes) {
    for (const { name, section } of items.flatMap((i) => i.others ?? [])) {
      if (known.has(name)) continue
      known.add(name)
      missing.push({ id: `other:${name}`, name, section, updatedAt })
    }
  }
  return missing.length === 0 ? ingredients : [...ingredients, ...missing]
}

/**
 * 選ぶ前に確かめる文。もう買った候補から、まだ買っていない別の候補へ変えるときだけ出す。
 * それ以外は undefined
 */
export function choiceWarning(
  picks: ChoicePick[],
  { choices, sources }: Shopping,
  keyOf: Names['keyOf'],
): string | undefined {
  for (const { slot, to } of picks) {
    const { sourceId, itemId, first, options } = slot
    const from = options.find((o) => o.key === slot.chosen)?.name
    if (to === null || from === undefined) continue
    const now = choices?.[sourceId]?.[itemId]
    const marks = sources[sourceId]
    const next = nextChoice(now, first, to, marks, keyOf)
    if (!now || next.mark === now.mark) continue
    if (!isBought(marks, now.mark) || isBought(marks, next.mark)) continue
    return `「${from}」は、もうチェックしたか、買って消しています。「${to}」に変えると、「${to}」を、まだ買っていない物として買い物リストに出します。`
  }
  return undefined
}
