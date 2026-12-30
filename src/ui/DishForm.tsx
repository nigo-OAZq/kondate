import { useRef, useState } from 'react'
import {
  changeSection,
  isTextAmount,
  parseForm,
  renameRow,
  type FormErrors,
  type FormRow,
  type FormValues,
} from '../domain/dishForm'
import { PlanError } from '../data/repository'
import { newId } from '../domain/id'
import {
  SECTIONS,
  type Dish,
  type DishDraft,
  type Ingredient,
  type SectionId,
} from '../domain/types'
import { ConfirmDialog } from './ConfirmDialog'

const UNITS = ['個', '本', '枚', 'g', 'ml', '大さじ', '小さじ', '丁', '束', '袋', 'パック', '切れ', 'かけ', '玉', '箱', '缶']

interface Props {
  /** 新規のときは undefined */
  dish?: Dish
  ingredients: Ingredient[]
  /** 今の週か先の週の、献立か作り置きで使っているか */
  planned: boolean
  onSave(draft: DishDraft): Promise<void>
  onDelete?: () => Promise<void>
  onCancel(): void
}

const emptyRow = (): FormRow => ({
  key: newId(),
  name: '',
  amount: '',
  unit: '',
  section: 'produce',
  chosenSection: 'produce',
})

function toFormValues(dish: Dish | undefined, ingredients: Ingredient[]): FormValues {
  if (!dish) return { name: '', servings: '2', rows: [emptyRow()] }
  const byId = new Map(ingredients.map((i) => [i.id, i]))
  return {
    name: dish.name,
    servings: String(dish.servings),
    rows: dish.items.map((item) => {
      const ingredient = byId.get(item.ingredientId)
      const section = ingredient?.section ?? 'other'
      const { quantity } = item
      return {
        key: item.id,
        name: ingredient?.name ?? '',
        section,
        chosenSection: section,
        amount: quantity.kind === 'number' ? String(quantity.value) : quantity.text,
        unit: quantity.kind === 'number' ? quantity.unit : '',
      }
    }),
  }
}

export function DishForm({ dish, ingredients, planned, onSave, onDelete, onCancel }: Props) {
  const [initial] = useState(() => toFormValues(dish, ingredients))
  const [seenSections] = useState(() =>
    Object.fromEntries(ingredients.map((i) => [i.name, i.section])),
  )
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<FormErrors>({ rows: {} })
  const [failure, setFailure] = useState('')
  const [asking, setAsking] = useState<'delete' | 'discard'>()
  const busy = useRef(false)

  const setRows = (update: (rows: FormRow[]) => FormRow[]) =>
    setValues((v) => ({ ...v, rows: update(v.rows) }))
  const patchRow = (key: string, patch: Partial<FormRow>) =>
    setRows((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  /** 二度押しを防ぎ、失敗したら入力を残したまま知らせる */
  const run = async (action: () => Promise<void>, message: string) => {
    if (busy.current) return
    busy.current = true
    setFailure('')
    try {
      await action()
    } catch (error) {
      console.error(error)
      setFailure(error instanceof PlanError ? `${error.message}。` : message)
    } finally {
      busy.current = false
    }
  }

  const submit = () => {
    const result = parseForm(values, dish?.id)
    if (result.errors) {
      setErrors(result.errors)
      setFailure('入力を直してください。')
      return
    }
    setErrors({ rows: {} })
    const draft = { ...result.draft, baseUpdatedAt: dish?.updatedAt, seenSections }
    void run(() => onSave(draft), '保存できませんでした。もう一度試してください。')
  }

  const cancel = () => {
    if (values === initial) onCancel()
    else setAsking('discard')
  }

  return (
    <main>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <header className="bar">
          <h1>{dish ? '料理を編集' : '料理を追加'}</h1>
        </header>

        <label className="field">
          <span>料理名</span>
          <input
            value={values.name}
            maxLength={50}
            aria-invalid={!!errors.name}
            onChange={(e) => {
              const name = e.target.value
              setValues((v) => ({ ...v, name }))
            }}
          />
          {errors.name && <span className="error">{errors.name}</span>}
        </label>

        <label className="field servings">
          <span>何人分</span>
          <input
            value={values.servings}
            inputMode="numeric"
            aria-invalid={!!errors.servings}
            onChange={(e) => {
              const servings = e.target.value
              setValues((v) => ({ ...v, servings }))
            }}
          />
          {errors.servings && <span className="error">{errors.servings}</span>}
        </label>

        <h2>材料</h2>
        <p className="hint">売り場は材料ごとに共通です。変えると、ほかの料理にも反映されます。</p>
        <datalist id="ingredient-names">
          {ingredients.map((i) => (
            <option key={i.id} value={i.name} />
          ))}
        </datalist>
        <datalist id="units">
          {UNITS.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>

        <ul className="rows">
          {values.rows.map((row, index) => {
            const rowErrors = errors.rows[row.key]
            const label = `材料${index + 1}`
            const noUnit = isTextAmount(row.amount)
            return (
              <li key={row.key} className="row">
                <label className="row-name">
                  <span>材料名</span>
                  <input
                    list="ingredient-names"
                    value={row.name}
                    maxLength={50}
                    aria-label={`${label}の材料名`}
                    aria-invalid={!!rowErrors?.name}
                    onChange={(e) => {
                      const name = e.target.value
                      setRows((rows) => renameRow(rows, row.key, name, ingredients))
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="remove"
                  aria-label={`${label}を消す`}
                  onClick={() => setRows((rows) => rows.filter((r) => r.key !== row.key))}
                >
                  ×
                </button>
                <label className="row-amount">
                  <span>数量</span>
                  <input
                    value={row.amount}
                    maxLength={20}
                    placeholder="2 / 適量"
                    aria-label={`${label}の数量`}
                    aria-invalid={!!rowErrors?.amount}
                    onChange={(e) => patchRow(row.key, { amount: e.target.value })}
                  />
                </label>
                <label className="row-unit">
                  <span>単位</span>
                  <input
                    list="units"
                    value={noUnit ? '' : row.unit}
                    maxLength={10}
                    disabled={noUnit}
                    aria-label={`${label}の単位`}
                    onChange={(e) => patchRow(row.key, { unit: e.target.value })}
                  />
                </label>
                <label className="row-section">
                  <span>売り場</span>
                  <select
                    value={row.section}
                    aria-label={`${label}の売り場`}
                    onChange={(e) => {
                      const section = e.target.value as SectionId
                      setRows((rows) => changeSection(rows, row.key, section))
                    }}
                  >
                    {SECTIONS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
                {(rowErrors?.name ?? rowErrors?.amount) && (
                  <p className="error">
                    {[rowErrors?.name, rowErrors?.amount].filter(Boolean).join('。')}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
        <button type="button" className="add-row" onClick={() => setRows((r) => [...r, emptyRow()])}>
          材料を足す
        </button>

        {onDelete && (
          <button type="button" className="delete-dish" onClick={() => setAsking('delete')}>
            この料理を削除
          </button>
        )}

        <footer className="actions">
          {failure && (
            <p className="error" role="alert">
              {failure}
            </p>
          )}
          <button type="button" onClick={cancel}>
            やめる
          </button>
          <button type="submit" className="primary">
            保存
          </button>
        </footer>
      </form>

      {asking === 'delete' && onDelete && (
        <ConfirmDialog
          message={
            planned
              ? `「${dish?.name}」は献立か作り置きで使っています。削除すると、今の週と先の週の献立と作り置きからも外れます。元には戻せません。`
              : `「${dish?.name}」を削除しますか？ 元には戻せません。`
          }
          confirmLabel="削除する"
          onClose={() => setAsking(undefined)}
          onConfirm={() => {
            setAsking(undefined)
            void run(onDelete, '削除できませんでした。もう一度試してください。')
          }}
        />
      )}
      {asking === 'discard' && (
        <ConfirmDialog
          message="変更を保存せずに戻りますか？"
          confirmLabel="保存せずに戻る"
          closeLabel="編集を続ける"
          onClose={() => setAsking(undefined)}
          onConfirm={onCancel}
        />
      )}
    </main>
  )
}
