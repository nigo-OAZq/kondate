import { useState } from 'react'
import { Modal } from './Modal'

interface Props {
  current: string
  /** その日にできない理由。問題なければ null */
  problemOf(date: string): string | null
  onSubmit(date: string): void
  onClose(): void
}

export function StartDateDialog({ current, problemOf, onSubmit, onClose }: Props) {
  const [date, setDate] = useState(current)
  const [problem, setProblem] = useState<string | null>(null)

  return (
    <Modal label="開始日を変える" onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          const found = problemOf(date)
          if (found) setProblem(found)
          else onSubmit(date)
        }}
      >
        <label className="field">
          <span>開始日（ここから7日間）</span>
          <input
            type="date"
            value={date}
            aria-invalid={!!problem}
            onChange={(e) => {
              setDate(e.target.value)
              setProblem(null)
            }}
          />
          {problem && (
            <span className="error" role="alert">
              {problem}
            </span>
          )}
        </label>
        <p className="hint">選んだ料理は元の日付に付いたままで、動きません。</p>
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            やめる
          </button>
          <button type="submit" className="primary">
            変える
          </button>
        </div>
      </form>
    </Modal>
  )
}
