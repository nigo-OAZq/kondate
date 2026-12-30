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
}

export interface Dish {
  id: string
  name: string
  /** 人数の設定があったころの名残。画面には出さず、終わった週の当時の量を計算するときだけ使う */
  servings?: number
  items: DishItem[]
  createdAt: string
  updatedAt: string
}

export interface Meal {
  id: string
  /** YYYY-MM-DD */
  date: string
  dishId: string
  /** 人数の設定があったころに終わった週にだけ残る。なければ、登録した分量のまま使う */
  servings?: number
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

/** 献立から計算した行に付けたチェック */
export interface Check {
  name: string
  /** null は「適量」の行 */
  unit: string | null
  /** チェックしたときの必要量。後で増えたかどうかを、これと比べる */
  amount: number | null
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
  state: StapleState
  updatedAt: string
}

/** その週の買い物リストで買った常備品。後の編集や削除で変わらないように、内容も写しておく */
export interface BoughtStaple {
  /** 常備品のID */
  id: string
  name: string
  amount: string
  section: SectionId
  /** チェックを外したときに戻す状態 */
  from: 'low' | 'out'
}

export interface Shopping {
  checks: Check[]
  /** 「家にある」にした材料名 */
  atHome: string[]
  extras: ExtraItem[]
  /** 同じ名前の常備品が「ある」でも、この週は買うことにした材料名 */
  needed?: string[]
  bought?: BoughtStaple[]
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
  /** 買い物リストに付けた印と、手で足した物。リスト自体は献立から毎回計算する */
  shopping?: Shopping
  /** 終わった週の、当時の料理と材料。後の編集や削除の影響を受けないように残す */
  snapshot?: { dishes: Dish[]; ingredients: Ingredient[] }
  createdAt: string
  updatedAt: string
}

export type Setting =
  | { id: 'sectionOrder'; order: SectionId[]; updatedAt: string }
  /** 最後に見ていた週 */
  | { id: 'lastWeek'; weekId: string; updatedAt: string }

/** 保存している全データ。書き出しと読み込みで使う */
export interface AllData {
  dishes: Dish[]
  ingredients: Ingredient[]
  weeks: Week[]
  settings: Setting[]
  /** 常備品に対応する前に書き出したファイルにはない */
  staples?: Staple[]
}

/** 保存前の料理。材料はIDではなく名前で持つ。 */
export interface DishDraft {
  /** 新規のときは undefined */
  id?: string
  name: string
  items: { name: string; section: SectionId; quantity: Quantity }[]
  /** 編集を始めたときの updatedAt。その後に相手が変えていたら、保存しない */
  baseUpdatedAt?: string
  /** 編集を始めたときの、材料名ごとの売り場。自分が変えていない売り場で、相手の変更を戻さないため */
  seenSections?: Record<string, SectionId>
}
