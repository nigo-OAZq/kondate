import { useState } from 'react'
import { periodProblem, type Period } from '../domain/shopping'
import { Modal } from './Modal'

interface Props {
  /** 今の絞り込み。なければ全部 */
  current: Period | undefined
  today: string
  onSubmit(period: Period | undefined): void
  onClose(): void
}

export function PeriodDialog({ current, today, onSubmit, onClose }: Props) {
  const [from, setFrom] = useState(current?.from ?? '')
  const [to, setTo] = useState(current?.to ?? '')
  const [problem, setProblem] = useState<string | null>(null)

  return (
    <Modal label="期間を絞る" onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          const period = { from: from || undefined, to: to || undefined }
          const found = periodProblem(period, today)
          if (found) setProblem(found)
          else onSubmit(period)
        }}
      >
        <p className="hint">この期間の献立の材料だけを出します。片方だけでも絞れます。</p>
        <label className="field">
          <span>いつから（空なら今日から）</span>
          <input
            type="date"
            value={from}
            min={today}
            onChange={(e) => {
              setFrom(e.target.value)
              setProblem(null)
            }}
          />
        </label>
        <label className="field">
          <span>いつまで（空なら最後まで）</span>
          <input
            type="date"
            value={to}
            min={today}
            aria-invalid={!!problem}
            onChange={(e) => {
              setTo(e.target.value)
              setProblem(null)
            }}
          />
          {problem && (
            <span className="error" role="alert">
              {problem}
            </span>
          )}
        </label>
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            やめる
          </button>
          {current && (
            <button type="button" onClick={() => onSubmit(undefined)}>
              全部に戻す
            </button>
          )}
          <button type="submit" className="primary">
            絞る
          </button>
        </div>
      </form>
    </Modal>
  )
}
