import { normalizeText } from './dishForm'
import type { Ingredient, NameGroup, SameNames, SectionId } from './types'

/** ひらがなとカタカナの違いをなくす。この違いだけの名前は、組にしなくても同じ物とみなす */
export const foldKana = (text: string) =>
  normalizeText(text).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))

/** 材料名の書き方の違いをそろえて調べるための窓口 */
export interface Names {
  /** 同じ物なら、同じ値になる */
  keyOf(name: string): string
  /** 買い物リストに出す名前。組の代表か、先に登録した書き方 */
  labelOf(name: string): string
  /** 登録済みの材料と同じ物なら、その売り場 */
  sectionOf(name: string): SectionId | undefined
}

export function namesOf(groups: NameGroup[], ingredients: Ingredient[]): Names {
  const labels = new Map<string, string>()
  const keys = new Map<string, string>()
  for (const { names } of groups) {
    const label = names[0]
    if (label === undefined) continue
    const key = foldKana(label)
    labels.set(key, label)
    for (const name of names) keys.set(foldKana(name), key)
  }
  const keyOf = (name: string) => {
    const folded = foldKana(name)
    return keys.get(folded) ?? folded
  }
  const owners = new Map<string, Ingredient>()
  for (const ingredient of ingredients) {
    const key = keyOf(ingredient.name)
    if (!labels.has(key)) labels.set(key, ingredient.name)
    // 組の中で売り場が違えば、代表の売り場を使う
    if (!owners.has(key) || ingredient.name === labels.get(key)) owners.set(key, ingredient)
  }
  return {
    keyOf,
    labelOf: (name) => labels.get(keyOf(name)) ?? name,
    sectionOf: (name) => owners.get(keyOf(name))?.section,
  }
}

/** names のどれかが入っている組 */
export function groupsWith(groups: NameGroup[], names: string[]): NameGroup[] {
  const folded = new Set(names.map(foldKana))
  return groups.filter((g) => g.names.some((n) => folded.has(foldKana(n))))
}

/** 名前を整え、空の名前と重なりを除く */
export const tidyNames = (names: string[]) => [
  ...new Set(names.map(normalizeText).filter((n) => n !== '')),
]

/** 自動ではまとめず、「同じ？」と聞く組み合わせ */
const PAIRS: [string, string][] = [
  ['酒', '料理酒'],
  ['酒', '日本酒'],
  ['小麦粉', '薄力粉'],
  ['サラダ油', '油'],
  ['ソース', 'ウスターソース'],
  ['ソース', '中濃ソース'],
  ['こしょう', 'テーブルコショウ'],
  ['黒こしょう', '粗びき黒こしょう'],
  ['中華だし', '鶏がらスープの素'],
  ['鶏がらスープ', '鶏がらスープの素'],
  ['だしの素', 'ほんだし'],
  ['コンソメ', '顆粒コンソメ'],
  ['コンソメ', '固形コンソメ'],
  ['みりん', 'みりん風調味料'],
  ['酢', '米酢'],
  ['酢', '穀物酢'],
  ['砂糖', '上白糖'],
  ['にんにく', 'にんにくチューブ'],
  ['にんにく', 'おろしにんにく'],
  ['にんにくチューブ', 'おろしにんにく'],
  ['しょうが', 'しょうがチューブ'],
  ['しょうが', 'おろししょうが'],
  ['しょうがチューブ', 'おろししょうが'],
  ['いりごま', '白ごま'],
  ['ごま', 'いりごま'],
  ['ごま', '白ごま'],
  ['ねぎ', '長ねぎ'],
  ['ねぎ', '青ねぎ'],
  ['ねぎ', '小ねぎ'],
  ['青ねぎ', '小ねぎ'],
  ['しそ', '大葉'],
  ['ひき肉', '豚ひき肉'],
  ['ひき肉', '合いびき肉'],
  ['豚バラ肉', '豚バラ薄切り肉'],
  ['鮭', '生鮭'],
  ['豆腐', '絹ごし豆腐'],
  ['豆腐', '木綿豆腐'],
  ['乾燥わかめ', 'カットわかめ'],
  ['わかめ', '乾燥わかめ'],
  ['わかめ', 'カットわかめ'],
  ['糸こんにゃく', 'しらたき'],
  ['パスタ', 'スパゲッティ'],
  ['ピザ用チーズ', 'とろけるチーズ'],
]

export interface Question {
  /** 答えを覚えるときの名前 */
  id: string
  /** 画面に出す、登録済みの書き方 */
  names: [string, string]
}

const idOf = (pair: [string, string]) => pair.join('/')

/**
 * その組み合わせを、まだ聞いてよいか。
 * どちらかの名前が、別の相手ともう同じ物なら聞かない。
 * ねぎを長ねぎと同じにした後で青ねぎとも同じにすると、長ねぎと青ねぎまで同じ物になるため
 */
function isOpen(pair: [string, string], { groups, answered }: SameNames): boolean {
  if (answered.includes(idOf(pair))) return false
  const { keyOf } = namesOf(groups, [])
  return !PAIRS.some(
    ([a, b]) => (pair.includes(a) || pair.includes(b)) && keyOf(a) === keyOf(b),
  )
}

/** まだ答えていない「同じ？」。registered は、料理と常備品に登録してある名前 */
export function questionsOf(same: SameNames, registered: string[]): Question[] {
  const { keyOf } = namesOf(same.groups, [])
  const nameByKey = new Map([...registered].reverse().map((n) => [keyOf(n), n]))
  return PAIRS.flatMap((pair) => {
    const [a, b] = pair.map((n) => nameByKey.get(keyOf(n)))
    return a && b && isOpen(pair, same) ? [{ id: idOf(pair), names: [a, b] }] : []
  })
}

/** 「同じ？」に答える。もう聞く必要がなくなっていたら undefined */
export function answer(same: SameNames, id: string, isSame: boolean): SameNames | undefined {
  const pair = PAIRS.find((p) => idOf(p) === id)
  if (!pair || !isOpen(pair, same)) return undefined
  const answered = [...same.answered, id]
  if (!isSame) return { ...same, answered }
  const joined = pair.flatMap((n) => groupsWith(same.groups, [n])[0]?.names ?? [n])
  const rest = same.groups.filter((g) => !groupsWith(same.groups, pair).includes(g))
  return { groups: [{ names: tidyNames(joined) }, ...rest], answered }
}
