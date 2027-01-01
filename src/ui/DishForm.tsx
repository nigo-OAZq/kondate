import { useRef, useState } from 'react'
import {
  changeSection,
  isTextAmount,
  parseForm,
  renameRow,
  type FormErrors,
  type FormName,
  type FormRow,
  type FormValues,
} from '../domain/dishForm'
import { PlanError } from '../data/repository'
import { MAX_OPTIONS, namesIn } from '../domain/choices'
import { newId } from '../domain/id'
import {
  SECTIONS,
  type Dish,
  type DishDraft,
  type DishKind,
  type Ingredient,
  type SectionId,
} from '../domain/types'
import { DISH_KINDS, kindOf } from '../domain/kinds'
import { youtubeVideo } from '../domain/link'
import { ReadError, describeServings, toRows, type ReadRecipe, type RecipeSource } from '../domain/recipe'
import type { Names } from '../domain/sameNames'
import { ConfirmDialog } from './ConfirmDialog'

const UNITS = ['個', '本', '枚', 'g', 'ml', '大さじ', '小さじ', '丁', '束', '袋', 'パック', '切れ', 'かけ', '玉', '箱', '缶']

interface Props {
  /** 新規のときは undefined */
  dish?: Dish
  /** 新しい料理に、最初から付けておく区分 */
  initialKind: DishKind
  ingredients: Ingredient[]
  names: Names
  /** 今の週か先の週の、献立か作り置き、候補で使っているか */
  planned: boolean
  /** 見出しの下に出す案内 */
  note?: string
  /** スクショか動画からレシピを読み取る。新しい料理のときだけ渡す */
  onRead?: (source: RecipeSource) => Promise<ReadRecipe>
  onSave(draft: DishDraft): Promise<void>
  onDelete?: () => Promise<void>
  onCancel(): void
}

const emptyName = (section: SectionId): FormName => ({
  key: newId(),
  name: '',
  section,
  chosenSection: section,
})
const emptyRow = (): FormRow => ({ ...emptyName('produce'), amount: '', unit: '' })

function toFormValues(
  dish: Dish | undefined,
  initialKind: DishKind,
  ingredients: Ingredient[],
  names: Names,
): FormValues {
  if (!dish) return { name: '', kind: initialKind, rows: [emptyRow()], url: '', memo: '' }
  const byId = new Map(ingredients.map((i) => [i.id, i]))
  return {
    name: dish.name,
    kind: kindOf(dish),
    url: dish.url ?? '',
    memo: dish.memo ?? '',
    rows: dish.items.map((item) => {
      const ingredient = byId.get(item.ingredientId)
      const section = (ingredient && names.sectionOf(ingredient.name)) ?? 'other'
      const { quantity } = item
      return {
        key: item.id,
        name: ingredient?.name ?? '',
        section,
        chosenSection: section,
        // 後から「同じ物」にした候補は、1つにまとめて出す。残すと、重なっていると言われて保存できない
        others: item.others
          ?.filter((o) => o.name !== ingredient?.name && namesIn(item, byId, names).includes(o.name))
          .map((o) => {
            const section = names.sectionOf(o.name) ?? o.section
            return { key: newId(), name: o.name, section, chosenSection: section }
          }),
        amount: quantity.kind === 'number' ? String(quantity.value) : quantity.text,
        unit: quantity.kind === 'number' ? quantity.unit : '',
      }
    }),
  }
}

export function DishForm({
  dish,
  initialKind,
  ingredients,
  names,
  planned,
  note,
  onRead,
  onSave,
  onDelete,
  onCancel,
}: Props) {
  const [initial] = useState(() => toFormValues(dish, initialKind, ingredients, names))
  const [seenSections] = useState(() =>
    Object.fromEntries(ingredients.map((i) => [i.name, names.sectionOf(i.name) ?? i.section])),
  )
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<FormErrors>({ rows: {} })
  const [failure, setFailure] = useState('')
  const [asking, setAsking] = useState<'delete' | 'discard'>()
  const busy = useRef(false)
  const [saving, setSaving] = useState(false)

  // 読み取っている間に「やめる」を押せるように、保存中とは分ける
  const [reading, setReading] = useState(false)
  const [readNote, setReadNote] = useState('')
  /** 読み取れなかった理由。押したボタンのそばに出す */
  const [readFailure, setReadFailure] = useState<{ isVideo: boolean; reason: string }>()
  const importSection = useRef<HTMLElement>(null)
  /** 今の入力を置き換えてよいか、確かめている読み取り元 */
  const [replacing, setReplacing] = useState<RecipeSource>()

  const read = async (source: RecipeSource) => {
    if (!onRead) return
    setReading(true)
    setReadNote('')
    setReadFailure(undefined)
    try {
      const recipe = await onRead(source)
      setValues((v) => ({
        ...v,
        name: recipe.name,
        kind: recipe.kind ?? v.kind,
        rows: toRows(recipe, names),
      }))
      setErrors({ rows: {} })
      setFailure('')
      setReadNote(describeServings(recipe.servings))
      // 動画のボタンは画面の下にあるので、入った内容が見える所まで戻す
      if ('video' in source) importSection.current?.scrollIntoView()
    } catch (error) {
      console.error(error)
      const reason =
        error instanceof ReadError
          ? `${error.message}。`
          : '読み取れませんでした。電波のある所で、もう一度試してください。'
      setReadFailure({ isVideo: 'video' in source, reason })
    } finally {
      setReading(false)
    }
  }
  const isBlank =
    values.name.trim() === '' && values.rows.every((r) =>
      [r.name, r.amount, r.unit, ...(r.others ?? []).map((o) => o.name)].every((v) => v.trim() === ''),
    )

  /** 入力があれば、置き換えてよいか確かめてから読み取る */
  const startReading = (source: RecipeSource) => {
    if (isBlank) void read(source)
    else setReplacing(source)
  }
  const video = onRead && youtubeVideo(values.url)

  const setRows = (update: (rows: FormRow[]) => FormRow[]) =>
    setValues((v) => ({ ...v, rows: update(v.rows) }))
  const patchRow = (key: string, patch: Partial<FormRow>) =>
    setRows((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  /** 二度押しを防ぎ、失敗したら入力を残したまま知らせる */
  const run = async (action: () => Promise<void>, message: string) => {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    setFailure('')
    try {
      await action()
    } catch (error) {
      console.error(error)
      setFailure(error instanceof PlanError ? `${error.message}。` : message)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const submit = () => {
    const result = parseForm(values, dish?.id, names.keyOf)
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
        {note && <p className="hint">{note}</p>}

        {onRead && (
          <section ref={importSection} className="import" aria-label="スクショから読み取る">
            <label className="import-button">
              {reading ? '読み取っています…' : 'スクショから読み取る'}
              <input
                type="file"
                accept="image/*"
                multiple
                disabled={reading || saving}
                onChange={(e) => {
                  const images = [...(e.target.files ?? [])]
                  // 同じ画像を選び直しても、もう一度読み取れるようにする
                  e.target.value = ''
                  if (images.length > 0) startReading({ images })
                }}
              />
            </label>
            <p role="status" className={readNote ? 'done' : 'hint'}>
              {readNote
                ? `${readNote}間違いがないか確かめてから、保存してください。`
                : 'レシピの画像を5枚まで選べます。料理名、区分、材料が、下の欄に入ります。YouTubeは、下のリンクの欄に貼ると動画からも読み取れます。'}
            </p>
            {readFailure && !readFailure.isVideo && (
              <p className="error" role="alert">
                {readFailure.reason}
              </p>
            )}
            <p className="fine-print">
              画像や動画のリンクは、読み取りのためにGoogleへ送られ、製品の改善に使われることがあります。個人的な内容が写った画像は選ばないでください。reCAPTCHAで保護されており、Googleの
              <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
                プライバシーポリシー
              </a>
              と
              <a href="https://policies.google.com/terms" target="_blank" rel="noreferrer">
                利用規約
              </a>
              が適用されます。
            </p>
          </section>
        )}

        <div inert={reading}>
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
          <div className="field">
            <span id="dish-kind">区分</span>
            <div className="states kinds" role="radiogroup" aria-labelledby="dish-kind">
              {DISH_KINDS.map(({ id, label }) => (
                <label key={id}>
                  <input
                    type="radio"
                    name="dish-kind"
                    checked={values.kind === id}
                    onChange={() => setValues((v) => ({ ...v, kind: id }))}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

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
                        setRows((rows) => renameRow(rows, row.key, name, names))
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
                        setRows((rows) => changeSection(rows, row.key, section, names))
                      }}
                    >
                      {SECTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {(row.others ?? []).map((other, i) => {
                    const otherLabel = `${label}の候補${i + 2}`
                    return (
                      <div key={other.key} className="other">
                        <input
                          list="ingredient-names"
                          value={other.name}
                          maxLength={50}
                          placeholder="または"
                          aria-label={`${otherLabel}の材料名`}
                          onChange={(e) => {
                            const name = e.target.value
                            setRows((rows) => renameRow(rows, other.key, name, names))
                          }}
                        />
                        <select
                          value={other.section}
                          aria-label={`${otherLabel}の売り場`}
                          onChange={(e) => {
                            const section = e.target.value as SectionId
                            setRows((rows) => changeSection(rows, other.key, section, names))
                          }}
                        >
                          {SECTIONS.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="remove"
                          aria-label={`${otherLabel}を消す`}
                          onClick={() =>
                            patchRow(row.key, { others: row.others?.filter((o) => o !== other) })
                          }
                        >
                          ×
                        </button>
                      </div>
                    )
                  })}
                  {(row.others ?? []).length < MAX_OPTIONS - 1 && (
                    <button
                      type="button"
                      className="add-other"
                      aria-label={`${label}に、どちらでもいい候補を足す`}
                      onClick={() =>
                        patchRow(row.key, { others: [...(row.others ?? []), emptyName(row.section)] })
                      }
                    >
                      ＋ どちらでもいい候補
                    </button>
                  )}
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

          <label className="field">
            <span>元のレシピのリンク（なくてもよい）</span>
            <input
              type="url"
              value={values.url}
              placeholder="https://"
              aria-invalid={!!errors.url}
              onChange={(e) => {
                const url = e.target.value
                setValues((v) => ({ ...v, url }))
              }}
            />
            {errors.url && <span className="error">{errors.url}</span>}
          </label>
          {video && (
            <div className="import">
              <button type="button" disabled={reading || saving} onClick={() => startReading({ video })}>
                {reading ? '読み取っています…' : '動画から読み取る'}
              </button>
              <p className="hint">公開されている動画だけ読み取れます。説明欄にしかない分量は「適量」になります。</p>
              {readFailure?.isVideo && (
                <p className="error" role="alert">
                  {readFailure.reason}
                </p>
              )}
            </div>
          )}
          <label className="field">
            <span>メモ（なくてもよい）</span>
            <textarea
              value={values.memo}
              aria-invalid={!!errors.memo}
              rows={4}
              onChange={(e) => {
                const memo = e.target.value
                setValues((v) => ({ ...v, memo }))
              }}
            />
            {errors.memo && <span className="error">{errors.memo}</span>}
          </label>
        </div>

        {onDelete && (
          <button type="button" className="delete-dish" disabled={saving} onClick={() => setAsking('delete')}>
            この料理を削除
          </button>
        )}

        <footer className="actions">
          {failure && (
            <p className="error" role="alert">
              {failure}
            </p>
          )}
          <button type="button" disabled={saving} onClick={cancel}>
            やめる
          </button>
          <button type="submit" className="primary" disabled={saving || reading}>
            {saving ? '保存中…' : '保存'}
          </button>
        </footer>
      </form>

      {asking === 'delete' && onDelete && (
        <ConfirmDialog
          message={
            planned
              ? `「${dish?.name}」は献立か作り置き、副菜・汁物の候補で使っています。削除すると、今の週と先の週のそれらからも外れます。元には戻せません。`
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
      {replacing && (
        <ConfirmDialog
          message="今の入力を消して、読み取った内容に置き換えますか？"
          confirmLabel="置き換える"
          onClose={() => setReplacing(undefined)}
          onConfirm={() => {
            setReplacing(undefined)
            void read(replacing)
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
