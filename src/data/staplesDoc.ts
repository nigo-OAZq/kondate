import { newId } from '../domain/id'
import type { Staple, StapleState } from '../domain/types'
import { SEED_STAPLES } from './seed'

/**
 * 常備品の、保存先での形。買い物リストの印と同じ集まりに、この名前で置く。
 * 圏外でも変えるので、2人が別々の物を変えても消し合わないように、1つずつの項目にする。
 */
export const STAPLES_ID = 'staples'

export interface StaplesDoc {
  /** 最初の常備品を入れたか。全部消した後に、もう一度入れないために使う */
  seeded?: boolean
  /**
   * order は並び順。追加のときだけ書く。圏外での編集が、相手が消した後に届くと、
   * 変えた項目だけが残る。order のない物は消した物として扱い、復活させない。
   */
  items?: Record<string, Omit<Staple, 'state'> & { order?: number }>
  /** items と分けることで、相手が消した物の状態を変えても、復活しない。ないものは「ある」 */
  states?: Record<string, StapleState>
}

export function fromStaplesDoc({ items = {}, states = {} }: StaplesDoc): Staple[] {
  return Object.values(items)
    .filter((item): item is typeof item & { order: number } => item.order !== undefined)
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    .map(({ order: _order, ...item }) => ({ ...item, state: states[item.id] ?? 'have' }))
}

export function toStaplesDoc(staples: Staple[]): StaplesDoc {
  return {
    seeded: true,
    items: Object.fromEntries(
      staples.map(({ state: _state, ...item }, order) => [item.id, { ...item, order }]),
    ),
    states: Object.fromEntries(staples.map((s) => [s.id, s.state])),
  }
}

export function seedStaples(existing: Staple[], updatedAt: string): Staple[] {
  const names = new Set(existing.map((s) => s.name))
  const added = SEED_STAPLES.filter((s) => !names.has(s.name)).map(
    (s): Staple => ({ id: newId(), ...s, amount: '', state: 'have', updatedAt }),
  )
  return [...added, ...existing]
}
