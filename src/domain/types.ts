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
  servings: number
  items: DishItem[]
  createdAt: string
  updatedAt: string
}

export interface Meal {
  id: string
  /** YYYY-MM-DD */
  date: string
  dishId: string
  servings: number
}

export interface Week {
  id: string
  /** YYYY-MM-DD */
  startDate: string
  /** 開始日を変えて7日間から外れた日の料理も、消さずに持っておく */
  meals: Meal[]
  /** 終わった週の、当時の料理と材料。後の編集や削除の影響を受けないように残す */
  snapshot?: { dishes: Dish[]; ingredients: Ingredient[] }
  createdAt: string
  updatedAt: string
}

/** 保存前の料理。材料はIDではなく名前で持つ。 */
export interface DishDraft {
  /** 新規のときは undefined */
  id?: string
  name: string
  servings: number
  items: { name: string; section: SectionId; quantity: Quantity }[]
}
