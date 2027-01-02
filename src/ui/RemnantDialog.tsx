import { useRef, useState } from 'react'
import { normalizeText } from '../domain/dishForm'
import type { Ingredient, Remnant } from '../domain/types'
import { Modal } from './Modal'

interface Props {
  /** 追加のときは undefined */
  remnant: Remnant | undefined
  ingredients: Ingredient[]
  failure: string
  onSubmit(item: Pick<Remnant, 'name' | 'note'>, base?: Remnant): Promise<void>
  onClose(): void
}

export function RemnantDialog({ remnant, ingredients, failure, onSubmit, onClose }: Props) {
  const [name, setName] = useState(remnant?.name ?? '')
  const [note, setNote] = useState(remnant?.note ?? '')
  const [nameMissing, setNameMissing] = useState(false)
  const busy = useRef(false)

  const title = remnant ? '使いかけを編集' : '使いかけを追加'
  return (
    <Modal label={title} onClose={onClose}>
      <h2 className="dialog-title">{title}</h2>
      <form
        noValidate
        onSubmit={async (event) => {
          event.preventDefault()
          if (normalizeText(name) === '') {
            setNameMissing(true)
            return
          }
          // 二度押しで2つ入らないようにする
          if (busy.current) return
          busy.current = true
          await onSubmit({ name, note }, remnant)
          busy.current = false
        }}
      >
        <datalist id="remnant-names">
          {ingredients.map((i) => (
            <option key={i.id} value={i.name} />
          ))}
        </datalist>
        <label className="field">
          <span>名前</span>
          <input
            value={name}
            maxLength={50}
            list="remnant-names"
            aria-invalid={nameMissing}
            onChange={(e) => {
              setName(e.target.value)
              setNameMissing(false)
            }}
          />
          {nameMissing && <span className="error">名前を入れてください</span>}
        </label>
        <label className="field">
          <span>残り（なくてもよい）</span>
          <input
            value={note}
            maxLength={30}
            placeholder="半分、冷凍庫に少しなど"
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {failure && (
          <p className="error" role="alert">
            {failure}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            やめる
          </button>
          <button type="submit" className="primary">
            保存
          </button>
        </div>
      </form>
    </Modal>
  )
}
