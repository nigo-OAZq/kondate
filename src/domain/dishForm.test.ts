import { describe, expect, it } from 'vitest'
import {
  changeSection,
  formatQuantity,
  isTextAmount,
  normalizeText,
  parseForm,
  parseQuantity,
  renameRow,
  type FormRow,
} from './dishForm'
import { namesOf } from './sameNames'

const row = (patch: Partial<FormRow>): FormRow => ({
  key: 'a',
  name: '玉ねぎ',
  amount: '1',
  unit: '個',
  section: 'produce',
  chosenSection: 'produce',
  ...patch,
})

describe('normalizeText', () => {
  it('前後の空白と全角・半角をそろえる', () => {
    expect(normalizeText('　ﾊﾑ ')).toBe('ハム')
    expect(normalizeText('Ａ５')).toBe('A5')
  })
  it('ひらがなと漢字の違いはまとめない', () => {
    expect(normalizeText('たまねぎ')).not.toBe(normalizeText('玉ねぎ'))
  })
})

describe('parseQuantity', () => {
  it('数字は、全角でも小数でも読む', () => {
    expect(parseQuantity('１．５', ' 個 ')).toEqual({ kind: 'number', value: 1.5, unit: '個' })
    expect(parseQuantity('.5', 'ｇ')).toEqual({ kind: 'number', value: 0.5, unit: 'g' })
  })
  it('言葉の量は単位なしで残す', () => {
    expect(parseQuantity('少々', '個')).toEqual({ kind: 'text', text: '少々' })
  })
  it.each(['', '0', '-1', '1/2', '½', '大さじ1', '1e3', '100000'])('「%s」はエラー', (amount) => {
    expect(parseQuantity(amount, '')).toHaveProperty('error')
  })
  it('単位が要らないのは言葉の量だけ', () => {
    expect(isTextAmount('適量')).toBe(true)
    expect(isTextAmount('')).toBe(false)
    expect(isTextAmount('2')).toBe(false)
  })
})

describe('parseForm', () => {
  it('正しい入力を保存用の形にし、空の行は無視する', () => {
    const result = parseForm({
      name: ' カレー ',
      kind: 'main',
      url: ' https://example.com/Ａ ',
      memo: ' 弱火で\n10分 ',
      rows: [row({ name: ' 玉ねぎ　' }), row({ key: 'b', name: '', amount: '', unit: '' })],
    })
    expect(result.draft).toEqual({
      id: undefined,
      name: 'カレー',
      kind: 'main',
      url: 'https://example.com/Ａ',
      memo: '弱火で\n10分',
      items: [
        { name: '玉ねぎ', section: 'produce', quantity: { kind: 'number', value: 1, unit: '個' }, was: 'a' },
      ],
    })
  })
  it('長すぎるメモとリンクは、切らずに知らせる', () => {
    const base = { name: 'a', kind: 'main' as const, rows: [], url: '', memo: 'あ'.repeat(5000) }
    expect(parseForm(base).draft?.memo).toHaveLength(5000)
    expect(parseForm({ ...base, memo: 'あ'.repeat(5001) }).errors?.memo).toContain('5001文字')
    expect(parseForm({ ...base, url: `https://example.com/${'a'.repeat(2000)}` }).errors?.url).toBeTruthy()
  })
  it('料理名なし、材料名なし、数量なしをそれぞれ知らせる', () => {
    const { errors } = parseForm({
      name: '　',
      kind: 'main',
      url: 'javascript:alert(1)',
      memo: '',
      rows: [row({ key: 'a', name: '' }), row({ key: 'b', amount: '' })],
    })
    expect(errors?.name).toBeTruthy()
    expect(errors?.url).toContain('https://')
    expect(errors?.rows.a?.name).toBeTruthy()
    expect(errors?.rows.b?.amount).toBeTruthy()
  })
})

describe('売り場の共有（入力中）', () => {
  const tofu = { id: 'i', name: '豆腐', section: 'tofu' as const, updatedAt: '' }

  it('登録済みの材料名を入れると、その売り場になる', () => {
    expect(renameRow([row({})], 'a', ' 豆腐', namesOf([], [tofu]))[0]).toMatchObject({ section: 'tofu' })
  })
  it('知らない材料名なら、売り場はそのまま', () => {
    expect(renameRow([row({})], 'a', 'なす', namesOf([], [tofu]))[0]).toMatchObject({ section: 'produce' })
  })
  it('入力途中で登録済みの名前を通っても、選んだ売り場に戻る', () => {
    const ham = { id: 'h', name: 'ハム', section: 'meat' as const, updatedAt: '' }
    let rows = changeSection([row({ name: '' })], 'a', 'frozen', namesOf([], []))
    const seen = ['ハ', 'ハム', 'ハムカ', 'ハムカツ'].map((name) => {
      rows = renameRow(rows, 'a', name, namesOf([], [ham]))
      return rows[0]!.section
    })
    expect(seen).toEqual(['frozen', 'meat', 'frozen', 'frozen'])
  })
  it('同じ材料が2行あれば、売り場は両方変わる', () => {
    const rows = [row({}), row({ key: 'b', unit: 'g' }), row({ key: 'c', name: '卵' })]
    expect(changeSection(rows, 'b', 'other', namesOf([], [])).map((r) => r.section)).toEqual([
      'other',
      'other',
      'produce',
    ])
  })
  it('登録済みの売り場より、入力中の別の行で変えた売り場を優先する', () => {
    const rows = [row({ name: '豆腐', section: 'other' }), row({ key: 'b', name: '' })]
    expect(renameRow(rows, 'b', '豆腐', namesOf([], [tofu]))[1]).toMatchObject({ section: 'other' })
  })
})

describe('formatQuantity', () => {
  it('大さじ・小さじは数字の前に置く', () => {
    expect(formatQuantity({ kind: 'number', value: 2, unit: '大さじ' })).toBe('大さじ2')
    expect(formatQuantity({ kind: 'number', value: 0.5, unit: '個' })).toBe('0.5個')
    expect(formatQuantity({ kind: 'text', text: '適量' })).toBe('適量')
  })
})
