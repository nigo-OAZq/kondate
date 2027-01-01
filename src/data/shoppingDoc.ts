import type { BoughtStaple, ExtraItem, ItemMark, Shopping, SourceMarks } from '../domain/types'

/**
 * 買い物リストの印の文書の名前。前の版のアプリは、同じ集まりに週ごとの文書を作っていた。
 * その文書はもう読まない。
 */
export const SHOPPING_ID = 'list'

/**
 * 買い物リストの印の、保存先での形。
 * 2人が別々の行を同時に変えても消し合わないように、配列ではなく行ごとの項目にする。
 */
export interface ShoppingDoc {
  /** 読み込みで置き換えたときの番号 */
  rev?: number
  sources?: Record<string, Partial<SourceMarks>>
  /** order は並び順 */
  extras?: Record<string, ExtraDoc>
  /**
   * 手で足した物のチェック。値はチェックした日時。
   * extras と分けることで、相手が消した物にチェックしても、復活しない。
   */
  extraChecks?: Record<string, string>
  /** キーは常備品のID */
  bought?: Record<string, BoughtStaple>
  /** 「どちらでもいい」材料で選んだ候補。古い版は知らないが、消すこともない */
  choices?: Shopping['choices']
}

type ExtraDoc = Omit<ExtraItem, 'checked'> & { order: number }

export function fromShoppingDoc(doc: ShoppingDoc): Shopping {
  return {
    sources: Object.fromEntries(
      Object.entries(doc.sources ?? {}).map(([id, { until = '', items = {}, home = {} }]) => [
        id,
        { until, items, home },
      ]),
    ),
    choices: doc.choices ?? {},
    bought: Object.values(doc.bought ?? {}).sort((a, b) => (a.id < b.id ? -1 : 1)),
    extras: Object.values(doc.extras ?? {})
      .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
      .map(({ order: _order, ...extra }) => {
        const checkedAt = doc.extraChecks?.[extra.id]
        return { ...extra, checked: !!checkedAt, updatedAt: checkedAt ?? extra.updatedAt }
      }),
  }
}

export function toShoppingDoc({ sources, extras, bought, choices = {} }: Shopping, now: string): ShoppingDoc {
  return {
    sources,
    choices,
    bought: Object.fromEntries(bought.map((b) => [b.id, b])),
    extras: Object.fromEntries(
      extras.map(({ checked: _checked, ...extra }, order) => [extra.id, { ...extra, order }]),
    ),
    extraChecks: Object.fromEntries(
      extras.filter((e) => e.checked).map((e) => [e.id, e.updatedAt || now]),
    ),
  }
}

/** 印を変える所だけ。T は、項目を消す目印の型 */
export type SourcesPatch<T> = Record<
  string,
  | T
  | {
      until: string
      items?: Record<string, { [K in keyof ItemMark]?: ItemMark[K] | T }>
      home?: SourceMarks['home']
    }
>
