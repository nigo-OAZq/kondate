import type { ReactNode } from 'react'
import type { Week } from '../domain/types'
import { defaultStartDate, formatDate, weekEnd } from '../domain/week'
import type { SelectedWeek } from './useSelectedWeek'

interface Props {
  week: SelectedWeek
  weeks: Week[]
  today: string
  /** 期間の右に置くボタン */
  action?: ReactNode
}

export function WeekNav({ week, weeks, today, action }: Props) {
  const { saved, startDate, finished, previous, next, select } = week
  return (
    <>
      <nav className="week-nav" aria-label="週の切り替え">
        <button
          type="button"
          disabled={!previous}
          onClick={() => previous && select({ kind: 'week', id: previous.id })}
        >
          前の週
        </button>
        {next ? (
          <button type="button" onClick={() => select({ kind: 'week', id: next.id })}>
            次の週
          </button>
        ) : (
          <button
            type="button"
            disabled={!saved}
            onClick={() => select({ kind: 'new', startDate: defaultStartDate(weeks, today) })}
          >
            新しい週
          </button>
        )}
      </nav>
      <div className="week-head">
        <h2>
          {formatDate(startDate)}〜{formatDate(weekEnd(startDate))}
        </h2>
        {action}
      </div>
      {finished && <p className="hint">終わった週です。見るだけで、変更はできません。</p>}
    </>
  )
}
