export const SECTIONS = [
  { id: 'produce', label: '野菜・果物' },
  { id: 'meat', label: '肉' },
  { id: 'fish', label: '魚' },
  { id: 'dairy', label: '卵・乳製品' },
  { id: 'tofu', label: '豆腐・練り物' },
  { id: 'frozen', label: '冷凍' },
  { id: 'pantry', label: '調味料・乾物' },
  { id: 'household', label: '日用品' },
  { id: 'other', label: 'その他' },
] as const

export type SectionId = (typeof SECTIONS)[number]['id']

/** 売り場は料理ではなく材料が持つ。だから1か所で変えると全部の料理に効く。 */
export interface Ingredient {
  id: string
  name: string
  section: SectionId
  updatedAt: string
}

/** 数字の量、または「少々」「適量」のような言葉の量。 */
export type Quantity =
  | { kind: 'number'; value: number; unit: string }
  | { kind: 'text'; text: string }

export interface DishItem {
  id: string
  ingredientId: string
  quantity: Quantity
  /**
   * 買い物リストの印に使う名前。「どちらでもいい」候補を入れ替えても変えない。同じ物の別の書き方に直したとき、直す前の名前を残す。
   * 印の名前が変わらないので、チェックも、相手が圏外で付けて後から届く印も、そのまま効く
   */
  markName?: string
  /**
   * 「どちらでもいい」ほかの候補。1つ目の候補は ingredientId。
   * 古い版のアプリは、ここだけで使う材料を一覧から消すので、IDではなく名前で持つ
   */
  others?: OtherName[]
}

export interface OtherName {
  name: string
  /** 材料の一覧から消えたときのための控え。普段は一覧の売り場を使う */
  section: SectionId
}

/**
 * 「どちらでもいい」材料で選んだこと。
 * チェックなどの印は動かさず、どの名前の印を使うかを mark で覚える。
 * 「まだ決めない」との間で変えても mark は同じなので、相手が圏外で付けた印も、後から届いて効く
 */
export interface Choice {
  /** 選んだ候補の、料理に書いた名前。null は「まだ決めない」 */
  to: string | null
  mark: string
  /** 別の候補へ変える前に使っていた印。元の候補に戻したときに、チェックも戻す */
  was: { to: string; mark: string }[]
}

/** 主菜、副菜、汁物 */
export type DishKind = 'main' | 'side' | 'soup'

export interface Dish {
  id: string
  name: string
  /** 区分に対応する前に保存した料理にはない。見るときは kindOf を通す */
  kind?: DishKind
  /** 人数の設定があったころの名残。前の版のアプリのためだけに残し、使わない */
  servings?: number
  /** 元のレシピのリンク。開く前に isLink で調べる */
  url?: string
  memo?: string
  items: DishItem[]
  createdAt: string
  updatedAt: string
}

export interface Meal {
  id: string
  /** YYYY-MM-DD */
  date: string
  dishId: string
  /** 人数の設定があったころに終わった週にだけ残る。もう使わない */
  servings?: number
  /** 「今週の副菜・汁物」の候補から入れた物か。外すと候補に戻る */
  fromCandidates?: true
}

/**
 * 「今週の副菜・汁物」の候補。日付を決めていない献立の1回分で、3回分なら3つ持つ。
 * 日付に入れるときも戻すときもIDを変えないので、買い物リストの印が残り、二重に数えない
 */
export interface Candidate {
  id: string
  dishId: string
}

/** 作り置き。日付がなく、材料は料理に登録した分量のまま使う */
export interface Batch {
  id: string
  dishId: string
  /** 「食べきった」を押したか */
  eaten: boolean
  updatedAt: string
}

/** 作り置きを食べる日。前の週に作った分も入る。材料は作る週に買うので、ここでは数えない */
export interface BatchMeal {
  id: string
  /** YYYY-MM-DD */
  date: string
  batchId: string
}

/** 手で足した物 */
export interface ExtraItem {
  id: string
  name: string
  /** 「2個」など自由に書く。空でもよい */
  amount: string
  section: SectionId
  checked: boolean
  updatedAt: string
}

export type StapleState = 'have' | 'low' | 'out'

/** 家に切らさず置いておきたい物 */
export interface Staple {
  id: string
  name: string
  /** 買う量。「1袋」など自由に書く。空でもよい */
  amount: string
  section: SectionId
  /** 常備品タブの見出しを自分で選んだときだけ持つ。分類のIDか、売り場の見出しに入れる 'section' */
  heading?: string
  state: StapleState
  updatedAt: string
}

/** 使いかけ。常備品に入れるほどではないが、家に残っている物。買い物リストには出さず、印にだけ使う */
export interface Remnant {
  id: string
  name: string
  /** 残りのひとこと。「半分」など自由に書く。空でもよい。計算には使わない */
  note: string
  updatedAt: string
}

/** 買い物リストで買って、まだリストから消していない常備品。後の編集や削除で変わらないように、内容も写しておく */
export interface BoughtStaple {
  /** 常備品のID */
  id: string
  name: string
  amount: string
  section: SectionId
  /** チェックを外したときに戻す状態 */
  from: 'low' | 'out'
}

/** 献立の1品の、材料1つ（名前と単位の組）に付けた印。数は、その献立の必要量のうちどこまでか */
export interface ItemMark {
  /** チェックした所まで。「適量」なら1 */
  checked?: number
  /** 買ってリストから消した所まで */
  bought?: number
  /**
   * 必要な分を全部買って消した。後で分量を増やしても、もう出さない。
   * at は消した日時、seen は、そのとき見ていた料理の updatedAt。
   * 圏外などで、先に増えていたことを知らずに消したときは、これで見分けて残りを出す。
   * others は、そのとき同じ料理に入っていた、同じ名前で別の単位の材料（itemKey）。
   * ここにない単位は後から変えた物なので、もう買った物として出さない
   */
  done?: { at: string; seen: string; others: string[] }
}

/**
 * 献立の1品（または作り置き1つ）に付けた印。
 * 献立ごとに持つので、後から足した献立の材料だけが、新しくリストに出る。
 */
export interface SourceMarks {
  /** その献立の週の最後の日。過ぎたら、この印は消してよい */
  until: string
  /** キーは itemKey */
  items: Record<string, ItemMark>
  /** キーは homeKey。home は「家にある」、buy は、常備品が「ある」でも買うことにした材料 */
  home: Record<string, 'home' | 'buy'>
}

/** 2人で使う1枚の買い物リストの印と、手で足した物。リスト自体は献立から毎回計算する */
export interface Shopping {
  /** キーは、献立の1品か作り置きのID */
  sources: Record<string, SourceMarks>
  extras: ExtraItem[]
  bought: BoughtStaple[]
  /**
   * 「どちらでもいい」材料で選んだこと。キーは、献立の1品か作り置きのIDと、DishItem の id。
   * 終わった週でも見られるように、印と違って消さずに残す
   */
  choices?: Record<string, Record<string, Choice>>
}

export interface Week {
  id: string
  /** YYYY-MM-DD */
  startDate: string
  /** 開始日を変えて7日間から外れた日の料理も、消さずに持っておく */
  meals: Meal[]
  /** この週に作る作り置き。作り置きに対応する前の週にはない */
  batches?: Batch[]
  /** この週の献立に入れた作り置き */
  batchMeals?: BatchMeal[]
  /** 今週の副菜・汁物の候補。対応する前の週にはない */
  candidates?: Candidate[]
  /** 終わった週の、当時の料理と材料。後の編集や削除の影響を受けないように残す */
  snapshot?: { dishes: Dish[]; ingredients: Ingredient[] }
  createdAt: string
  updatedAt: string
}

export type Setting =
  | { id: 'sectionOrder'; order: SectionId[]; updatedAt: string }
  /** 最後に見ていた週 */
  | { id: 'lastWeek'; weekId: string; updatedAt: string }

/** 材料1つのだいたいの重さ。グラムを個数に直して買うために使う。材料名ごとに1つ */
export interface Weight {
  name: string
  /** 「個」「本」など */
  unit: string
  /** 1つあたりのグラム */
  grams: number
}

/** 書き方は違うが、同じ物として扱う材料名の組。先頭が代表。1つの名前は1つの組にだけ入る */
export interface NameGroup {
  names: string[]
}

/** 2人で共有する「同じ物」 */
export interface SameNames {
  groups: NameGroup[]
  /** もう答えた「同じ？」。Question の id */
  answered: string[]
}

/** 保存している全データ。書き出しと読み込みで使う */
export interface AllData {
  dishes: Dish[]
  ingredients: Ingredient[]
  weeks: Week[]
  settings: Setting[]
  /** 常備品に対応する前に書き出したファイルにはない */
  staples?: Staple[]
  /** 買い物リストを1つにする前に書き出したファイルにはない */
  shopping?: Shopping
  /** 目安の重さに対応する前に書き出したファイルにはない */
  weights?: Weight[]
  /** 「同じ物」に対応する前に書き出したファイルにはない */
  same?: SameNames
  /** 使いかけに対応する前に書き出したファイルにはない */
  remnants?: Remnant[]
}

/** 保存前の料理。材料はIDではなく名前で持つ。 */
export interface DishDraft {
  /** 新規のときは undefined */
  id?: string
  name: string
  /** 省くと、今の区分のまま */
  kind?: DishKind
  /** 省くと今のまま、空なら消す */
  url?: string
  memo?: string
  /** was は、編集する前の行の DishItem の id。足した行では、見つからない id か undefined */
  items: {
    name: string
    section: SectionId
    quantity: Quantity
    was?: string
    /** 「どちらでもいい」ほかの候補 */
    others?: { name: string; section: SectionId }[]
  }[]
  /** 編集を始めたときの updatedAt。その後に相手が変えていたら、保存しない */
  baseUpdatedAt?: string
  /** 編集を始めたときの、材料名ごとの売り場。自分が変えていない売り場で、相手の変更を戻さないため */
  seenSections?: Record<string, SectionId>
}
