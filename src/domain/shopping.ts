import { formatQuantity } from './dishForm'
import {
  SECTIONS,
  type Check,
  type Dish,
  type Ingredient,
  type SectionId,
  type Shopping,
  type Week,
} from './types'
import { batchesOf, weekDates } from './week'

/** 献立から計算した、買い物リストの1行 */
export interface ShoppingLine {
  key: string
  name: string
  section: SectionId
  /** null は、数字のない「適量」の行 */
  measure: { unit: string; amount: number } | null
}

export const EMPTY_SHOPPING: Shopping = { checks: [], atHome: [], extras: [] }

/** 買い物リストをまだ触っていない週は、中身が空 */
export const shoppingOf = (week: Week | undefined): Shopping => week?.shopping ?? EMPTY_SHOPPING

/**
 * 献立の材料を、人数に合わせて計算して合算する。
 * 足すのは名前と単位が両方同じものだけ。7日間から外れた日の料理は入れない。
 * 作り置きは、作る週にだけ登録した分量のまま入れる。「食べきった」にしても、買う物は変わらない。
 */
export function buildLines(week: Week, dishes: Dish[], ingredients: Ingredient[]): ShoppingLine[] {
  const dates = new Set(weekDates(week.startDate))
  const dishById = new Map(dishes.map((d) => [d.id, d]))
  const ingredientById = new Map(ingredients.map((i) => [i.id, i]))
  const lines = new Map<string, ShoppingLine>()

  // servings がないもの（作り置き）は、登録した分量のまま使う
  const cooked: { dishId: string; servings?: number }[] = [
    ...week.meals.filter((m) => dates.has(m.date)),
    ...batchesOf(week).map(({ dishId }) => ({ dishId })),
  ]
  for (const { dishId, servings } of cooked) {
    const dish = dishById.get(dishId)
    if (!dish) continue
    for (const { ingredientId, quantity } of dish.items) {
      const ingredient = ingredientById.get(ingredientId)
      if (!ingredient) continue
      const { name, section } = ingredient
      const unit = quantity.kind === 'number' ? quantity.unit : null
      const key = JSON.stringify([name, unit])
      const line = lines.get(key) ?? {
        key,
        name,
        section,
        measure: unit === null ? null : { unit, amount: 0 },
      }
      if (line.measure && quantity.kind === 'number') {
        line.measure.amount += (quantity.value * (servings ?? dish.servings)) / dish.servings
      }
      lines.set(key, line)
    }
  }

  // 献立を変えても行の位置が大きく動かないように、名前順にする。「適量」は同じ材料の最後
  return [...lines.values()].sort(
    (a, b) =>
      a.name.localeCompare(b.name, 'ja') ||
      Number(!a.measure) - Number(!b.measure) ||
      (a.measure?.unit ?? '').localeCompare(b.measure?.unit ?? '', 'ja'),
  )
}

/** 表示するときだけ、小数第2位までに四捨五入する */
export function formatLine({ measure }: Pick<ShoppingLine, 'measure'>): string {
  if (!measure) return '適量'
  // 1.005 のような数が、計算の誤差で切り捨てられないようにしてから丸める
  const rounded = Math.round(Number((measure.amount * 100).toPrecision(12))) / 100
  return formatQuantity({
    kind: 'number',
    value: rounded === 0 ? 0.01 : rounded,
    unit: measure.unit,
  })
}

export const isSameLine = (check: Check, line: Pick<ShoppingLine, 'name' | 'measure'>) =>
  check.name === line.name && check.unit === (line.measure?.unit ?? null)

/**
 * チェックの状態。チェックしたときの量と比べ、今の必要量のほうが多ければ外れる。
 * 減っただけなら残る。「適量」は比べられないので残る。
 */
export function checkState(
  line: ShoppingLine,
  checks: Check[],
): { checked: boolean; increasedFrom?: string } {
  const check = checks.find((c) => isSameLine(c, line))
  if (!check) return { checked: false }
  if (!line.measure || check.amount === null) return { checked: true }
  // 1/3 を足し合わせたときなどの計算の誤差は、増えたことにしない
  if (line.measure.amount <= check.amount + 1e-6) return { checked: true }
  return {
    checked: false,
    increasedFrom: formatLine({ measure: { unit: line.measure.unit, amount: check.amount } }),
  }
}

/** 保存されている順番を、今ある売り場だけの過不足のない並びにする */
export function completeSectionOrder(saved: readonly string[] = []): SectionId[] {
  const all: SectionId[] = SECTIONS.map((s) => s.id)
  const known = saved.filter((id): id is SectionId => (all as string[]).includes(id))
  return [...new Set([...known, ...all])]
}

/** 売り場を1つ上（-1）か下（1）へ動かす。端なら動かさない */
export function moveInOrder(order: SectionId[], id: SectionId, step: -1 | 1): SectionId[] {
  const from = order.indexOf(id)
  const to = from + step
  if (from < 0 || to < 0 || to >= order.length) return order
  const next = [...order]
  next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}
