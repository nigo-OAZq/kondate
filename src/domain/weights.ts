import { normalizeText } from './dishForm'
import type { Names } from './sameNames'
import type { Weight } from './types'

export const MAX_GRAMS = 99999

const GRAMS: Record<string, number> = { g: 1, グラム: 1, kg: 1000, キログラム: 1000 }

/** 数え方。「玉」「コ」「ケ」は「個」と同じとみなす */
const counterOf = (unit: string) => (/^(玉|コ|ケ|ヶ)$/.test(unit) ? '個' : unit)

const gramsOf = (unit: string): number | undefined => GRAMS[unit.toLowerCase()]

/** 材料ごとの目安。同じ物に2つあれば、代表の目安を使う。代表になければ、先に登録したほう */
export function weightsByKey(weights: Weight[], names: Names): Map<string, Weight> {
  const byKey = new Map<string, Weight>()
  for (const weight of weights) {
    const key = names.keyOf(weight.name)
    if (!byKey.has(key) || weight.name === names.labelOf(weight.name)) byKey.set(key, weight)
  }
  return byKey
}

/**
 * 買い物リストで合算するときの単位と、そこへ直すときに掛ける数。
 * 目安のある材料だけ、グラムを個数に直し、「玉」などを「個」とそろえる。
 */
export function convertUnit(
  unit: string,
  weight: Weight | undefined,
): { unit: string; rate: number; fromGrams: boolean } {
  if (!weight) return { unit, rate: 1, fromGrams: false }
  const grams = gramsOf(unit)
  if (grams !== undefined) {
    return { unit: weight.unit, rate: grams / weight.grams, fromGrams: true }
  }
  const counter = counterOf(unit)
  const same = counter === counterOf(weight.unit)
  return { unit: same ? weight.unit : counter, rate: 1, fromGrams: false }
}

/** 入力した目安を整える。おかしければ、そのまま画面に出せる理由を返す */
export function parseWeight(input: {
  name: string
  unit: string
  grams: string
}): Weight | { error: string } {
  const name = normalizeText(input.name)
  const unit = normalizeText(input.unit)
  const text = normalizeText(input.grams)
  const grams = Number(text)
  if (name === '') return { error: '材料名を入れてください' }
  if (unit === '') return { error: '数え方（個、本など）を入れてください' }
  if (/\d/.test(unit) || gramsOf(unit) !== undefined) {
    return { error: '数え方には「個」「本」などを入れてください' }
  }
  if (!/^\d+(\.\d+)?$/.test(text) || grams <= 0 || grams > MAX_GRAMS) {
    return { error: `重さは、0より大きく${MAX_GRAMS}以下の数字で入れてください` }
  }
  return { name, unit, grams }
}
