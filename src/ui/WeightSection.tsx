import { useRef, useState } from 'react'
import { PlanError, type Data, type Repository } from '../data/repository'
import { parseWeight } from '../domain/weights'
import type { Ingredient, Weight } from '../domain/types'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'

interface Props {
  data: Data
  repository: Repository
  onChanged(): Promise<void>
}

/** 設定の画面の「材料の目安」 */
export function WeightSection({ data, repository, onChanged }: Props) {
  // 開くたびに新しい入れ物にして、保存を待つ間に開き直した画面と見分ける
  const [editing, setEditing] = useState<{ weight?: Weight }>()
  const [failure, setFailure] = useState<{ text: string; from: object }>()

  const open = (weight?: Weight) => {
    setFailure(undefined)
    setEditing({ weight })
  }
  const close = () => {
    setFailure(undefined)
    setEditing(undefined)
  }
  /** from は操作した画面。返事を待つ間に別の目安を開いていたら、そちらは閉じない */
  const run = async (from: object, action: () => Promise<void>) => {
    setFailure(undefined)
    try {
      await action()
      await onChanged()
      setEditing((now) => (now === from ? undefined : now))
    } catch (error) {
      console.error(error)
      const text =
        error instanceof PlanError ? error.message : '保存できませんでした。もう一度試してください。'
      setFailure({ text, from })
    }
  }

  // ダイアログを section の外に置き、設定の画面のボタンの見た目が効かないようにする
  return (
    <>
      <section className="setting">
        <h2>材料の目安</h2>
        <p className="hint">
          買い物リストで、グラムを個数に直すときに使う、だいたいの重さです。目安がない材料は、グラムのまま出ます。
        </p>
        {failure && failure.from !== editing && (
          <p className="error" role="alert">
            {failure.text}
          </p>
        )}
        <ul className="weights">
          {data.weights.map((weight) => (
            <li key={weight.name}>
              <button
                type="button"
                aria-label={`${weight.name}の目安を編集`}
                onClick={() => open(weight)}
              >
                <span className="shop-name">{weight.name}</span>
                <span className="shop-amount">
                  1{weight.unit}＝{weight.grams}g
                </span>
                <span className="staple-edit">編集</span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => open()}>
          目安を追加
        </button>
      </section>
      {editing && (
        <WeightDialog
          weight={editing.weight}
          ingredients={data.ingredients}
          failure={failure?.from === editing ? failure.text : ''}
          onClose={close}
          onSubmit={(next, base) => run(editing, () => repository.saveWeight(next, base))}
          onDelete={(name) => run(editing, () => repository.removeWeight(name))}
        />
      )}
    </>
  )
}

interface DialogProps {
  /** 追加のときは undefined */
  weight: Weight | undefined
  ingredients: Ingredient[]
  failure: string
  onSubmit(next: Weight, base?: Weight): Promise<void>
  onDelete(name: string): Promise<void>
  onClose(): void
}

function WeightDialog({ weight, ingredients, failure, onSubmit, onDelete, onClose }: DialogProps) {
  const [name, setName] = useState(weight?.name ?? '')
  const [unit, setUnit] = useState(weight?.unit ?? '個')
  const [grams, setGrams] = useState(weight ? String(weight.grams) : '')
  const [problem, setProblem] = useState('')
  const [deleting, setDeleting] = useState(false)
  const busy = useRef(false)
  const title = weight ? '目安を編集' : '目安を追加'
  const shown = problem || failure

  return (
    <Modal label={title} onClose={onClose}>
      <h2 className="dialog-title">{title}</h2>
      <form
        noValidate
        onSubmit={async (event) => {
          event.preventDefault()
          const next = parseWeight({ name, unit, grams })
          setProblem('error' in next ? next.error : '')
          if ('error' in next || busy.current) return
          busy.current = true
          await onSubmit(next, weight)
          busy.current = false
        }}
      >
        <datalist id="weight-names">
          {ingredients.map((i) => (
            <option key={i.id} value={i.name} />
          ))}
        </datalist>
        <label className="field">
          <span>材料名</span>
          <input
            value={name}
            maxLength={50}
            list="weight-names"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="field">
          <span>数え方</span>
          <input
            value={unit}
            maxLength={10}
            placeholder="個、本など"
            onChange={(e) => setUnit(e.target.value)}
          />
        </label>
        <label className="field">
          <span>1つの重さ（グラム）</span>
          <input
            value={grams}
            inputMode="decimal"
            maxLength={8}
            onChange={(e) => setGrams(e.target.value)}
          />
        </label>
        {shown && (
          <p className="error" role="alert">
            {shown}
          </p>
        )}
        <div className="dialog-actions">
          {weight && (
            <button type="button" className="delete-staple" onClick={() => setDeleting(true)}>
              削除
            </button>
          )}
          <button type="button" onClick={onClose}>
            やめる
          </button>
          <button type="submit" className="primary">
            保存
          </button>
        </div>
      </form>
      {deleting && weight && (
        <ConfirmDialog
          message={`「${weight.name}」の目安を削除しますか？ 買い物リストでは、グラムのまま出るようになります。`}
          confirmLabel="削除する"
          onClose={() => setDeleting(false)}
          onConfirm={() => {
            setDeleting(false)
            void onDelete(weight.name)
          }}
        />
      )}
    </Modal>
  )
}
