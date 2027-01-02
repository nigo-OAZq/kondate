import type { Names } from './sameNames'
import type { Remnant } from './types'

/**
 * 材料に付ける「家に使いかけあり（半分）」の印。使いかけがなければ空。
 * names は行の材料名。「どちらでもいい」材料で、まだ決めていなければ候補の全部を渡すと、どの候補かも出す
 */
export function remnantMarks(
  names: string[],
  remnants: Remnant[],
  keyOf: Names['keyOf'],
): string[] {
  return names.flatMap((name) => {
    const found = remnants.filter((r) => keyOf(r.name) === keyOf(name))
    if (found.length === 0) return []
    const notes = found.map((r) => r.note).filter((note) => note !== '')
    const which = names.length > 1 ? `${name}の` : ''
    return [`家に${which}使いかけあり${notes.length > 0 ? `（${notes.join('、')}）` : ''}`]
  })
}
