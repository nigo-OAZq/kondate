import { foldKana } from './sameNames'
import type { Dish, Ingredient, NameGroup } from './types'

/** かな、全角・半角、大文字・小文字の違いをなくす */
const fold = (text: string) => foldKana(text).toLowerCase()

/** 検索で見る文字。料理名と、材料の名前。「どちらでもいい」材料は、どれを選んでいても全部の候補 */
export function wordsOf(dish: Dish, ingredients: Ingredient[]): string[] {
  const used = new Set(dish.items.map((i) => i.ingredientId))
  return [
    dish.name,
    ...ingredients.filter((i) => used.has(i.id)).map((i) => i.name),
    ...dish.items.flatMap((i) => i.others ?? []).map((o) => o.name),
  ]
}

/**
 * 別の書き方 spelling の中に term があるか。かな2文字までは、頭にあるときだけにする。
 * 「ツナ」で「こまつな」（小松菜）が見つかるような、たまたまの一致を避けるため
 */
const isIn = (term: string, spelling: string) =>
  /^[ぁ-ゖー]{1,2}$/.test(term) ? spelling.startsWith(term) : spelling.includes(term)

/**
 * 検索の文字に当てはまるかを調べる関数を作る。空白で区切った言葉が、それぞれ words のどれかに入っていればよい。
 * 同じ物の別の書き方でも当てはまる。何も入れていなければ、全部当てはまる
 */
export function searcher(query: string, groups: NameGroup[]): (words: string[]) => boolean {
  const spellings = groups.map((g) => g.names.map(fold))
  const terms = fold(query)
    .split(/\s+/)
    .filter((t) => t !== '')
    // 「醤油」と全部入れたら、料理名の「しょうゆラーメン」も見つかるように、ほかの書き方でも探す
    .map((term) => ({ term, others: spellings.filter((s) => s.includes(term)).flat() }))
  return (words) => {
    if (terms.length === 0) return true
    // 「醤」まで入れた所でも「しょうゆ」が見つかるように、材料のほかの書き方も見る
    const written = words.map(fold)
    const spelled = spellings.filter((s) => s.some((n) => written.includes(n))).flat()
    return terms.every(
      ({ term, others }) =>
        written.some((w) => w.includes(term) || others.some((o) => isIn(o, w))) ||
        spelled.some((s) => isIn(term, s)),
    )
  }
}
