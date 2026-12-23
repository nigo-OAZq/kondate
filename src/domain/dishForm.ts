import type { DishDraft, Ingredient, Quantity, SectionId } from './types'

/** 前後の空白と、全角・半角の違いをそろえる。 */
export function normalizeText(text: string): string {
  return text.normalize('NFKC').trim()
}

export interface FormRow {
  key: string
  name: string
  amount: string
  unit: string
  section: SectionId
  /**
   * 本人が選んだ売り場。「ハムカツ」の入力途中で「ハム」の売り場に
   * 合わせた後、登録済みの名前でなくなったら、これに戻す。
   */
  chosenSection: SectionId
}

export interface FormValues {
  name: string
  servings: string
  rows: FormRow[]
}

export interface FormErrors {
  name?: string
  servings?: string
  /** 行の key ごとのエラー */
  rows: Record<string, { name?: string; amount?: string }>
}

const NUMBER = /^(\d+(\.\d+)?|\.\d+)$/
const MAX_AMOUNT = 99999
const MAX_SERVINGS = 99

export function parseQuantity(amount: string, unit: string): Quantity | { error: string } {
  const text = normalizeText(amount)
  if (text === '') return { error: '数量か「適量」などを入れてください' }
  if (NUMBER.test(text)) {
    const value = Number(text)
    if (value <= 0) return { error: '0より大きい数字にしてください' }
    if (value > MAX_AMOUNT) return { error: `${MAX_AMOUNT}以下にしてください` }
    return { kind: 'number', value, unit: normalizeText(unit) }
  }
  // 「1/2」や「大さじ1」を言葉として保存すると、合算から黙って漏れてしまう
  if (/\d/.test(text)) {
    return { error: '数字だけで入れてください（半分は0.5）。単位は隣の欄へ' }
  }
  return { kind: 'text', text }
}

/** 数字以外の言葉が入っていて、単位が要らない状態か。 */
export function isTextAmount(amount: string): boolean {
  const quantity = parseQuantity(amount, '')
  return 'kind' in quantity && quantity.kind === 'text'
}

export function parseForm(
  values: FormValues,
  id?: string,
): { draft: DishDraft; errors: null } | { draft: null; errors: FormErrors } {
  const errors: FormErrors = { rows: {} }

  const name = values.name.trim()
  if (name === '') errors.name = '料理名を入れてください'

  const servingsText = normalizeText(values.servings)
  const servings = Number(servingsText)
  if (!/^\d+$/.test(servingsText) || servings < 1 || servings > MAX_SERVINGS) {
    errors.servings = `1から${MAX_SERVINGS}までの整数にしてください`
  }

  const items: DishDraft['items'] = []
  for (const row of values.rows) {
    const rowName = normalizeText(row.name)
    // 何も書いていない行は無視する
    if (rowName === '' && row.amount.trim() === '' && row.unit.trim() === '') continue

    const quantity = parseQuantity(row.amount, row.unit)
    const rowErrors: { name?: string; amount?: string } = {}
    if (rowName === '') rowErrors.name = '材料名を入れてください'
    if ('error' in quantity) rowErrors.amount = quantity.error
    if (rowErrors.name || rowErrors.amount) errors.rows[row.key] = rowErrors
    if (rowName !== '' && !('error' in quantity)) {
      items.push({ name: rowName, section: row.section, quantity })
    }
  }

  if (errors.name || errors.servings || Object.keys(errors.rows).length > 0) {
    return { draft: null, errors }
  }
  return { draft: { id, name, servings, items }, errors: null }
}

/** 材料名を変える。すでにある材料なら、その売り場に合わせる。 */
export function renameRow(
  rows: FormRow[],
  key: string,
  name: string,
  ingredients: Ingredient[],
): FormRow[] {
  const normalized = normalizeText(name)
  const known =
    normalized === ''
      ? undefined
      : (rows.find((r) => r.key !== key && normalizeText(r.name) === normalized) ??
        ingredients.find((i) => i.name === normalized))
  return rows.map((r) =>
    r.key === key ? { ...r, name, section: known?.section ?? r.chosenSection } : r,
  )
}

/** 売り場を変える。同じ名前の材料の行は、まとめて変える。 */
export function changeSection(rows: FormRow[], key: string, section: SectionId): FormRow[] {
  const target = normalizeText(rows.find((r) => r.key === key)?.name ?? '')
  return rows.map((r) =>
    r.key === key || (target !== '' && normalizeText(r.name) === target)
      ? { ...r, section, chosenSection: section }
      : r,
  )
}

export function formatQuantity(quantity: Quantity): string {
  if (quantity.kind === 'text') return quantity.text
  const value = String(quantity.value)
  // 「大さじ2」のように、単位が数字の前に来るもの
  return /^(大さじ|小さじ|カップ)$/.test(quantity.unit)
    ? `${quantity.unit}${value}`
    : `${value}${quantity.unit}`
}
