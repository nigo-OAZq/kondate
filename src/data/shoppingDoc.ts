import type { BoughtStaple, Check, ExtraItem, Shopping } from '../domain/types'

/**
 * 買い物リストの印の、保存先での形。
 * 2人が別々の行を同時に変えても消し合わないように、配列ではなく行ごとの項目にする。
 */
export interface ShoppingDoc {
  checks?: Record<string, Check>
  atHome?: Record<string, string>
  /** order は並び順 */
  extras?: Record<string, Omit<ExtraItem, 'checked'> & { order: number }>
  /**
   * 手で足した物のチェック。値はチェックした日時。
   * extras と分けることで、相手が消した物にチェックしても、復活しない。
   */
  extraChecks?: Record<string, string>
  needed?: Record<string, string>
  /** キーは常備品のID */
  bought?: Record<string, BoughtStaple>
}

// 材料名が「__」で始まると項目名に使えないので、前に文字を付ける
export const checkKey = ({ name, unit }: Pick<Check, 'name' | 'unit'>) =>
  `c${JSON.stringify([name, unit])}`
export const homeKey = (name: string) => `h${name}`

const byKey = <T>(map: Record<string, T> = {}): T[] =>
  Object.entries(map)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, value]) => value)

export function fromShoppingDoc(doc: ShoppingDoc): Shopping {
  const needed = byKey(doc.needed)
  const bought = byKey(doc.bought)
  return {
    ...(needed.length > 0 && { needed }),
    ...(bought.length > 0 && { bought }),
    checks: byKey(doc.checks),
    atHome: byKey(doc.atHome),
    extras: Object.values(doc.extras ?? {})
      .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
      .map(({ order: _order, ...extra }) => {
        const checkedAt = doc.extraChecks?.[extra.id]
        return { ...extra, checked: !!checkedAt, updatedAt: checkedAt ?? extra.updatedAt }
      }),
  }
}

export function toShoppingDoc(
  { checks, atHome, extras, needed = [], bought = [] }: Shopping,
  now: string,
): ShoppingDoc {
  return {
    needed: Object.fromEntries(needed.map((name) => [homeKey(name), name])),
    bought: Object.fromEntries(bought.map((b) => [b.id, b])),
    checks: Object.fromEntries(checks.map((c) => [checkKey(c), c])),
    atHome: Object.fromEntries(atHome.map((name) => [homeKey(name), name])),
    extras: Object.fromEntries(
      extras.map(({ checked: _checked, ...extra }, order) => [extra.id, { ...extra, order }]),
    ),
    extraChecks: Object.fromEntries(
      extras.filter((e) => e.checked).map((e) => [e.id, e.updatedAt || now]),
    ),
  }
}
