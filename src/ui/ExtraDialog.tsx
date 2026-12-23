import { useRef, useState } from 'react'
import { SECTIONS, type ExtraItem, type SectionId } from '../domain/types'
import { Modal } from './Modal'

interface Props {
  failure: string
  onSubmit(item: Pick<ExtraItem, 'name' | 'amount' | 'section'>): Promise<void>
  onClose(): void
}

export function ExtraDialog({ failure, onSubmit, onClose }: Props) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [section, setSection] = useState<SectionId>('household')
  const [nameMissing, setNameMissing] = useState(false)
  const busy = useRef(false)

  return (
    <Modal label="手で足す" onClose={onClose}>
      <form
        noValidate
        onSubmit={async (event) => {
          event.preventDefault()
          if (name.trim() === '') {
            setNameMissing(true)
            return
          }
          // 二度押しで2つ入らないようにする
          if (busy.current) return
          busy.current = true
          await onSubmit({ name, amount, section })
          busy.current = false
        }}
      >
        <label className="field">
          <span>名前</span>
          <input
            value={name}
            maxLength={50}
            aria-invalid={nameMissing}
            onChange={(e) => {
              setName(e.target.value)
              setNameMissing(false)
            }}
          />
          {nameMissing && <span className="error">名前を入れてください</span>}
        </label>
        <label className="field">
          <span>量（なくてもよい）</span>
          <input
            value={amount}
            maxLength={20}
            placeholder="2個、1袋など"
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label className="field">
          <span>売り場</span>
          <select value={section} onChange={(e) => setSection(e.target.value as SectionId)}>
            {SECTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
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
            足す
          </button>
        </div>
      </form>
    </Modal>
  )
}
