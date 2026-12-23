import type { Batch } from '../domain/types'
import { formatDate, type Leftover } from '../domain/week'

interface Props {
  /** この週に作る分 */
  batches: (Batch & { name: string })[]
  /** 前の週に作った残り */
  leftovers: Leftover[]
  finished: boolean
  onPick(): void
  onRemove(batchId: string): void
  onSetEaten(batchId: string, eaten: boolean): void
  onFinishLeftover(leftover: Leftover): void
}

export function BatchSection({
  batches,
  leftovers,
  finished,
  onPick,
  onRemove,
  onSetEaten,
  onFinishLeftover,
}: Props) {
  return (
    <section className="batches" aria-label="作り置き">
      <div className="day-head">
        <h3>作り置き</h3>
        {!finished && (
          <button type="button" aria-label="作り置きの料理を選ぶ" onClick={onPick}>
            料理を選ぶ
          </button>
        )}
      </div>
      {finished && batches.length === 0 && <p className="hint">なし</p>}
      {finished && batches.length > 0 && (
        <p className="hint">「食べきった」だけは、終わった週でも変えられます。</p>
      )}
      {batches.length > 0 && (
        <ul className="meals">
          {batches.map(({ id, name, eaten }) => (
            <li key={id} className="meal">
              <span className="meal-name">{name}</span>
              <span className="batch-actions">
                {eaten && <span className="eaten-mark">食べきった</span>}
                <button
                  type="button"
                  aria-label={eaten ? `${name}を食べきる前に戻す` : `${name}を食べきった`}
                  onClick={() => onSetEaten(id, !eaten)}
                >
                  {eaten ? '戻す' : '食べきった'}
                </button>
                {!finished && (
                  <button
                    type="button"
                    className="remove"
                    aria-label={`${name}を作り置きから外す`}
                    onClick={() => onRemove(id)}
                  >
                    ×
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {leftovers.length > 0 && (
        <>
          <h4>残ってる作り置き</h4>
          <ul className="meals" aria-label="残ってる作り置き">
            {leftovers.map((leftover) => (
              <li key={leftover.batchId} className="meal">
                <span className="meal-name">
                  {leftover.name}
                  <span className="made-in">{formatDate(leftover.weekStart)}からの週の分</span>
                </span>
                <span className="batch-actions">
                  <button
                    type="button"
                    aria-label={`${formatDate(leftover.weekStart)}からの週の${leftover.name}を食べきった`}
                    onClick={() => onFinishLeftover(leftover)}
                  >
                    食べきった
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
