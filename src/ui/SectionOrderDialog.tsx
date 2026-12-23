import { SECTIONS, type SectionId } from '../domain/types'
import { Modal } from './Modal'

interface Props {
  order: SectionId[]
  failure: string
  onMove(id: SectionId, step: -1 | 1): void
  onClose(): void
}

const LABELS = new Map(SECTIONS.map((s) => [s.id, s.label]))

export function SectionOrderDialog({ order, failure, onMove, onClose }: Props) {
  return (
    <Modal label="売り場の順番" className="picker" onClose={onClose}>
      <header className="picker-head">
        <h2>売り場の順番</h2>
        <button type="button" className="primary" onClick={onClose}>
          完了
        </button>
      </header>
      <p className="hint">どの週のリストも、この順番で並びます。</p>
      {failure && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}
      <ol className="picker-list">
        {order.map((id, index) => (
          <li key={id} className="order-item">
            <span>{LABELS.get(id)}</span>
            <span className="stepper">
              <button
                type="button"
                aria-label={`${LABELS.get(id)}を上へ`}
                disabled={index === 0}
                onClick={() => onMove(id, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`${LABELS.get(id)}を下へ`}
                disabled={index === order.length - 1}
                onClick={() => onMove(id, 1)}
              >
                ↓
              </button>
            </span>
          </li>
        ))}
      </ol>
    </Modal>
  )
}
