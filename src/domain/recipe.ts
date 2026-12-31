import { formatQuantity, normalizeText, type FormRow } from './dishForm'
import { newId } from './id'
import { isDishKind } from './kinds'
import type { Names } from './sameNames'
import { SECTIONS, type DishKind, type SectionId } from './types'

/** 読み取る元。スクショか、youtubeVideo でそろえたYouTubeのリンク */
export type RecipeSource = { images: File[] } | { video: string }

/** スクショか動画から読み取ったレシピ。書いてあるとおりの内容で、まだ計算していない */
export interface ReadRecipe {
  name: string
  /** 主菜、副菜、汁物の推測。分からなければ null */
  kind: DishKind | null
  /** 何人分か。書いていなければ null */
  servings: number | null
  items: {
    name: string
    /** 数字の量。「少々」や、書いていないときは null */
    amount: number | null
    unit: string
    /** 「少々」などの言葉の量 */
    words: string
    section: SectionId
  }[]
}

/** 読み取れなかったときの、そのまま画面に出せる理由を持つエラー */
export class ReadError extends Error {}

/** 取り込むときにそろえる人数 */
const TARGET_SERVINGS = 2
/** 登録画面の入力欄の長さに合わせる */
const MAX_NAME = 50
const MAX_WORD = 10

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const toText = (v: unknown, max: number) =>
  typeof v === 'string' ? normalizeText(v).replace(/\s+/g, ' ').slice(0, max).trim() : ''
const toPositive = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null

/** 読み取りの返事を調べて、使える形にそろえる。材料が1つもなければ undefined */
export function parseReadRecipe(text: string): ReadRecipe | undefined {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!isObject(data) || !Array.isArray(data.items)) return undefined
  const items = data.items.filter(isObject).flatMap((item) => {
    const name = toText(item.name, MAX_NAME)
    if (name === '') return []
    return {
      name,
      amount: toPositive(item.amount),
      unit: toText(item.unit, MAX_WORD),
      words: toText(item.words, MAX_WORD),
      section: SECTIONS.find((s) => s.id === item.section)?.id ?? 'other',
    }
  })
  if (items.length === 0) return undefined
  return {
    name: toText(data.name, MAX_NAME),
    kind: isDishKind(data.kind) ? data.kind : null,
    servings: toPositive(data.servings),
    items,
  }
}

/** 登録画面に入れる行。2人分に計算し直し、登録済みの材料と同じ物なら売り場を合わせる */
export function toRows({ servings, items }: ReadRecipe, names: Names): FormRow[] {
  const scale = servings === null ? 1 : TARGET_SERVINGS / servings
  const sections = new Map<string, SectionId>()
  return items.map(({ name, amount, unit, words, section: guessed }) => {
    // 同じ材料が2回出てきたら、売り場を先に出たほうにそろえる
    const section = sections.get(names.keyOf(name)) ?? names.sectionOf(name) ?? guessed
    sections.set(names.keyOf(name), section)
    const row = { key: newId(), name, section, chosenSection: section }
    if (amount === null) {
      // 数字の入った言葉は合算から漏れるので、登録画面で断られる。「適量」にしておく
      return { ...row, amount: words === '' || /\d/.test(words) ? '適量' : words, unit: '' }
    }
    const value = Math.max(0.01, Math.round(Number((amount * scale * 100).toPrecision(12))) / 100)
    return { ...row, amount: String(value), unit }
  })
}

/** どう計算したかの案内 */
export function describeServings(servings: number | null): string {
  if (servings === null) return '何人分か書いていなかったので、書いてある分量のまま入れました。'
  if (servings === TARGET_SERVINGS) return '2人分のレシピなので、書いてある分量のまま入れました。'
  return `${formatQuantity({ kind: 'number', value: servings, unit: '人分' })}のレシピを、2人分に計算し直しました。`
}
