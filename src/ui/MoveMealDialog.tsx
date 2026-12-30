import { formatDate } from '../domain/week'
import { Modal } from './Modal'

interface Props {
  name: string
  /** その週の7日間 */
  dates: string[]
  current: string
  /** 同じ料理が入っている日 */
  taken: string[]
  onMove(date: string): void
  onClose(): void
}

export function MoveMealDialog({ name, dates, current, taken, onMove, onClose }: Props) {
  return (
    <Modal label={`${name}の日を変える`} onClose={onClose}>
      <h2 className="dialog-title">「{name}」をどの日に移しますか？</h2>
      <ul className="move-days">
        {dates.map((date) => (
          <li key={date}>
            <button type="button" disabled={taken.includes(date)} onClick={() => onMove(date)}>
              {formatDate(date)}
              {date === current ? '（今の日）' : taken.includes(date) && '（もう入っています）'}
            </button>
          </li>
        ))}
      </ul>
      <div className="dialog-actions">
        <button type="button" onClick={onClose}>
          やめる
        </button>
      </div>
    </Modal>
  )
}
