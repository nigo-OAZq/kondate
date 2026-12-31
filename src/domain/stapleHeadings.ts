import { foldKana } from './sameNames'
import { SECTIONS, type SectionId, type Staple } from './types'

/** 常備品タブだけで使う分類と、自動で入れる名前。買い物リストの見出しには使わない */
export const STAPLE_GROUPS = [
  {
    id: 'basic',
    label: '基本の調味料',
    names: ['砂糖', '塩', 'しょうゆ', '酒', 'みりん', '酢', 'みそ', '塩胡椒', '黒こしょう', 'テーブルコショウ', 'こしょう', '粗びき黒こしょう'],
  },
  {
    id: 'sauce',
    label: 'たれ・ソース',
    names: ['ポン酢', 'めんつゆ', 'ソース', 'オイスターソース', 'ケチャップ', 'マヨネーズ', 'ウスターソース', '中濃ソース'],
  },
  {
    id: 'stock',
    label: 'だし・中華',
    names: ['だしの素', '鶏がらスープの素', '中華だし', '豆板醤', '甜麺醤', 'コチュジャン', 'ラー油', 'コンソメ', '顆粒コンソメ', '固形コンソメ', 'ほんだし'],
  },
  { id: 'oil', label: '油', names: ['サラダ油', 'ごま油', 'オリーブオイル'] },
  { id: 'tube', label: 'チューブ', names: ['にんにくチューブ', 'しょうがチューブ'] },
  {
    id: 'dry',
    label: '粉・乾物・麺',
    names: ['小麦粉', '片栗粉', 'パン粉', 'パスタ', 'いりごま', 'かつお節', '薄力粉', 'スパゲッティ', '白ごま', 'すりごま', '乾燥わかめ', 'カットわかめ'],
  },
  {
    id: 'curry',
    label: 'カレー・シチュー',
    names: ['カレールー', 'シチュールー', 'ハヤシルー', 'カレー粉', 'シチュールウ', 'ハヤシルウ'],
  },
] as const

export type StapleGroupId = (typeof STAPLE_GROUPS)[number]['id']
/** 常備品タブの見出し。分類か、分類に入らない物の売り場 */
export type StapleHeading = StapleGroupId | SectionId

const LABELS = new Map<StapleHeading, string>([
  ...SECTIONS.map((s) => [s.id, s.label] as const),
  ...STAPLE_GROUPS.map((g) => [g.id, g.label] as const),
  ['pantry', 'その他の調味料・乾物'],
])
export const headingLabel = (heading: StapleHeading) => LABELS.get(heading)!

export const isStapleGroup = (v: unknown): v is StapleGroupId => STAPLE_GROUPS.some((g) => g.id === v)

/** 見出しの並び。「調味料・乾物」の位置に、分類を先に出す */
export const headingsIn = (sectionOrder: SectionId[]): StapleHeading[] =>
  sectionOrder.flatMap((s) => (s === 'pantry' ? [...STAPLE_GROUPS.map((g) => g.id), s] : [s]))

/** 常備品が入る見出しを調べる関数を作る。keyOf は「同じ物」なら同じ値になるもの */
export function headingFinder(keyOf: (name: string) => string) {
  const byName = new Map<string, StapleGroupId>()
  const bySame = new Map<string, StapleGroupId>()
  for (const { id, names } of STAPLE_GROUPS) {
    for (const name of names) {
      byName.set(foldKana(name), id)
      const key = keyOf(name)
      if (!bySame.has(key)) bySame.set(key, id)
    }
  }
  return ({ name, section, heading }: Pick<Staple, 'name' | 'section' | 'heading'>): StapleHeading => {
    if (heading === 'section') return section
    // 知らない値は、選んでいないのと同じに扱う
    if (isStapleGroup(heading)) return heading
    // 一覧にある名前そのものを先に見る。別の分類の物と「同じ物」にしても、動かないようにするため
    return byName.get(foldKana(name)) ?? bySame.get(keyOf(name)) ?? section
  }
}
