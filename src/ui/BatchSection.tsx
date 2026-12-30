import { DishName } from './DishDialog'
import { formatDate, type MadeBatch } from '../domain/week'

interface Props {
  /** この週に作る分 */
  batches: MadeBatch[]
  /** 前の週に作った残り */
  leftovers: MadeBatch[]
  finished: boolean
  /** 料理の中身を開く操作。料理が見つからなければ undefined */
  openerOf(batch: MadeBatch): (() => void) | undefined
  onPick(): void
  onRemove(batchId: string): void
  onSetEaten(batch: MadeBatch, eaten: boolean): void
}

export function BatchSection({
  batches,
  leftovers,
  finished,
  openerOf,
  onPick,
  onRemove,
  onSetEaten,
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
          {batches.map((batch) => {
            const { id, name, eaten } = batch
            return (
              <li key={id} className="meal">
                <DishName name={name} onOpen={openerOf(batch)} />
                <span className="batch-actions">
                  {eaten && <span className="eaten-mark">食べきった</span>}
                  <button
                    type="button"
                    aria-label={eaten ? `${name}を食べきる前に戻す` : `${name}を食べきった`}
                    onClick={() => onSetEaten(batch, !eaten)}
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
            )
          })}
        </ul>
      )}
      {leftovers.length > 0 && (
        <>
          <h4>残ってる作り置き</h4>
          <ul className="meals" aria-label="残ってる作り置き">
            {leftovers.map((leftover) => (
              <li key={leftover.id} className="meal">
                <DishName name={leftover.name} onOpen={openerOf(leftover)}>
                  <span className="made-in">{formatDate(leftover.weekStart)}からの週の分</span>
                </DishName>
                <span className="batch-actions">
                  <button
                    type="button"
                    aria-label={`${formatDate(leftover.weekStart)}からの週の${leftover.name}を食べきった`}
                    onClick={() => onSetEaten(leftover, true)}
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
