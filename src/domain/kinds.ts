import type { Dish, DishKind } from './types'

export const DISH_KINDS: { id: DishKind; label: string }[] = [
  { id: 'main', label: '主菜' },
  { id: 'side', label: '副菜' },
  { id: 'soup', label: '汁物' },
]

export const isDishKind = (v: unknown): v is DishKind => DISH_KINDS.some((k) => k.id === v)

/** 区分がなかったころから入っている定番の料理。ほかは主菜とみなす */
const FORMER: Record<string, DishKind | undefined> = {
  みそ汁: 'soup',
  ほうれん草のおひたし: 'side',
  ポテトサラダ: 'side',
  きんぴらごぼう: 'side',
  冷ややっこ: 'side',
}

/**
 * 料理の区分。区分に対応する前に保存した料理は、書き直さずに、読むときに名前で決める。
 * 前の版のアプリで料理を保存すると区分が消えるので、いつもこれを通して見る
 */
export const kindOf = ({ kind, name }: Pick<Dish, 'kind' | 'name'>): DishKind =>
  kind ?? (Object.hasOwn(FORMER, name) ? FORMER[name] : undefined) ?? 'main'

/** 主菜、副菜、汁物の順にまとめる。中の並びは変えず、空の区分は入れない */
export function groupByKind<T extends Pick<Dish, 'kind' | 'name'>>(dishes: T[]) {
  return DISH_KINDS.map(({ id, label }) => ({
    id,
    label,
    dishes: dishes.filter((d) => kindOf(d) === id),
  })).filter((g) => g.dishes.length > 0)
}

/** 主菜、副菜、汁物の順に並べるための数 */
export const kindOrder = (kind: DishKind) => DISH_KINDS.findIndex((k) => k.id === kind)
