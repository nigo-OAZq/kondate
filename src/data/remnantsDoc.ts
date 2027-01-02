import type { Remnant } from '../domain/types'

/**
 * 使いかけの、保存先での形。買い物リストの印と同じ集まりに、この名前で置く。
 * 常備品と別の文書にすることで、使いかけを知らない古い版で読み込みをしても消えない。
 */
export const REMNANTS_ID = 'remnants'

export interface RemnantsDoc {
  /**
   * order は並び順。追加のときだけ書く。圏外での編集が、相手が使い切った後に届くと、
   * 変えた項目だけが残る。order のない物は使い切った物として扱い、復活させない。
   */
  items?: Record<string, Remnant & { order?: number }>
}

export function fromRemnantsDoc({ items = {} }: RemnantsDoc): Remnant[] {
  return Object.values(items)
    .filter((item): item is typeof item & { order: number } => item.order !== undefined)
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    .map(({ order: _order, ...item }) => item)
}

export function toRemnantsDoc(remnants: Remnant[]): RemnantsDoc {
  return {
    items: Object.fromEntries(remnants.map((item, order) => [item.id, { ...item, order }])),
  }
}
