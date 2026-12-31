import { isLink } from './link'
import type { Names } from './sameNames'
import type { DishDraft, DishKind, Quantity, SectionId } from './types'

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
  kind: DishKind
  rows: FormRow[]
  url: string
  memo: string
}

export interface FormErrors {
  name?: string
  url?: string
  memo?: string
  /** 行の key ごとのエラー */
  rows: Record<string, { name?: string; amount?: string }>
}

const NUMBER = /^(\d+(\.\d+)?|\.\d+)$/
const MAX_AMOUNT = 99999
/** 全部の料理を1つの文書に入れるので、保存先の上限（1MiB）に届かないようにする */
const MAX_MEMO = 5000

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

  // 全角・半角をそろえるとリンクが変わってしまうので、前後の空白だけを取る
  const url = values.url.trim()
  if (url !== '' && !isLink(url)) errors.url = 'https:// から始まるリンクを1つだけ入れてください（2000文字まで）'
  // 入力欄で黙って切ると、消えたことに気づけない
  const memo = values.memo.trim()
  if (memo.length > MAX_MEMO) {
    errors.memo = `${MAX_MEMO}文字以下にしてください（今は${memo.length}文字）`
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
      items.push({ name: rowName, section: row.section, quantity, was: row.key })
    }
  }

  if (errors.name || errors.url || errors.memo || Object.keys(errors.rows).length > 0) {
    return { draft: null, errors }
  }
  return { draft: { id, name, kind: values.kind, url, memo, items }, errors: null }
}

/** 材料名を変える。すでにある材料か、それと同じ物なら、その売り場に合わせる。 */
export function renameRow(
  rows: FormRow[],
  key: string,
  name: string,
  names: Names,
): FormRow[] {
  const target = names.keyOf(name)
  const known =
    target === ''
      ? undefined
      : (rows.find((r) => r.key !== key && names.keyOf(r.name) === target)?.section ??
        names.sectionOf(name))
  return rows.map((r) =>
    r.key === key ? { ...r, name, section: known ?? r.chosenSection } : r,
  )
}

/** 売り場を変える。同じ物の行は、まとめて変える。 */
export function changeSection(
  rows: FormRow[],
  key: string,
  section: SectionId,
  names: Names,
): FormRow[] {
  const target = names.keyOf(rows.find((r) => r.key === key)?.name ?? '')
  return rows.map((r) =>
    r.key === key || (target !== '' && names.keyOf(r.name) === target)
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
