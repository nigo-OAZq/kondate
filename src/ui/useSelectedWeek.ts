import { useState } from 'react'
import { PlanError, type Data, type Repository } from '../data/repository'
import type { Week } from '../domain/types'
import { defaultStartDate, initialWeek, isFinished } from '../domain/week'

/** 見ている週。new は、まだ何も入れておらず保存していない週 */
export type Selection = { kind: 'week'; id: string } | { kind: 'new'; startDate: string }

/** 週ごとの画面（献立、買い物）が共通で受け取るもの */
export interface WeekScreenProps {
  data: Data
  today: string
  repository: Repository
  /** 未選択なら、今の週か先の週を見せる */
  selection: Selection | undefined
  onSelect(selection: Selection): void
  onChanged(): Promise<void>
}

export interface SelectedWeek {
  /** 保存済みの週。まだ保存していない新しい週なら undefined */
  saved: Week | undefined
  startDate: string
  finished: boolean
  previous: Week | undefined
  next: Week | undefined
  failure: string
  clearFailure(): void
  select(selection: Selection): void
  /**
   * 今見ている週を選択として固定する。未選択のままだと、開始日を変えたり
   * 日付をまたいだりしたときに、操作の途中で別の週に切り替わってしまう。
   */
  pin(): void
  /** 変更して読み直す。action が週のIDを返したら、その週を選ぶ。成功したら true */
  run(action: () => Promise<string | void>): Promise<boolean>
}

export function useSelectedWeek({
  data: { weeks },
  today,
  selection,
  onSelect,
  onChanged,
}: WeekScreenProps): SelectedWeek {
  const [failure, setFailure] = useState('')

  const selected =
    selection &&
    weeks.find((w) =>
      selection.kind === 'week' ? w.id === selection.id : w.startDate === selection.startDate,
    )
  // 選び直すのは、別のタブの読み込みで週がなくなったときと、
  // 保存しないまま7日間が過ぎて、新しい週をもう作れないとき
  const lost =
    selection && !selected && (selection.kind === 'week' || isFinished(selection, today))
  const saved = !selection || lost ? initialWeek(weeks, today) : selected
  const startDate =
    saved?.startDate ??
    (selection?.kind === 'new' && !lost
      ? selection.startDate
      : defaultStartDate(weeks, today))

  const select = (target: Selection) => {
    setFailure('')
    onSelect(target)
  }

  return {
    saved,
    startDate,
    finished: isFinished({ startDate }, today),
    previous: weeks.findLast((w) => w.startDate < startDate),
    next: weeks.find((w) => w.startDate > startDate),
    failure,
    clearFailure: () => setFailure(''),
    select,
    pin: () => select(saved ? { kind: 'week', id: saved.id } : { kind: 'new', startDate }),
    async run(action) {
      setFailure('')
      try {
        const weekId = await action()
        await onChanged()
        if (weekId) onSelect({ kind: 'week', id: weekId })
        return true
      } catch (error) {
        console.error(error)
        setFailure(
          error instanceof PlanError
            ? error.message
            : '保存できませんでした。もう一度試してください。',
        )
        return false
      }
    },
  }
}
