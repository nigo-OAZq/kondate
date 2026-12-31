import { formatDate, weekEnd } from '../domain/week'
import type { SelectedWeek } from './useSelectedWeek'

interface Props {
  week: SelectedWeek
  /** 期間を押したとき */
  onOpen(): void
}

export function WeekNav({ week, onOpen }: Props) {
  const { startDate, finished, previous, next, select } = week
  const period = `${formatDate(startDate)}〜${formatDate(weekEnd(startDate))}`
  return (
    <>
      <nav className="week-nav" aria-label="週の切り替え">
        <button
          type="button"
          aria-label="前の週"
          disabled={!previous}
          onClick={() => previous && select({ kind: 'week', id: previous.id })}
        >
          ‹
        </button>
        <h1>
          <button type="button" aria-label={`${period}の献立。週の操作を開く`} onClick={onOpen}>
            {period}
          </button>
        </h1>
        <button
          type="button"
          aria-label="次の週"
          disabled={!next}
          onClick={() => next && select({ kind: 'week', id: next.id })}
        >
          ›
        </button>
      </nav>
      {finished && <p className="hint">終わった週です。見るだけで、変更はできません。</p>}
    </>
  )
}
