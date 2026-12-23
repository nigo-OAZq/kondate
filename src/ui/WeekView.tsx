import { useState } from 'react'
import { PlanError, type Data, type Repository } from '../data/repository'
import {
  MAX_SERVINGS,
  defaultStartDate,
  dishesOfWeek,
  formatDate,
  initialWeek,
  isFinished,
  startDateProblem,
  weekDates,
  weekEnd,
} from '../domain/week'
import { DishPicker } from './DishPicker'
import { StartDateDialog } from './StartDateDialog'

/** 見ている週。new は、まだ料理を選んでおらず保存していない週 */
export type Selection = { kind: 'week'; id: string } | { kind: 'new'; startDate: string }

interface Props {
  data: Data
  today: string
  repository: Repository
  /** 未選択なら、今の週か先の週を見せる */
  selection: Selection | undefined
  onSelect(selection: Selection): void
  onChanged(): Promise<void>
}

export function WeekView({ data, today, repository, selection, onSelect, onChanged }: Props) {
  const { weeks } = data
  const [pickingDate, setPickingDate] = useState<string>()
  const [changingStart, setChangingStart] = useState(false)
  const [failure, setFailure] = useState('')

  const selected =
    selection &&
    weeks.find((w) =>
      selection.kind === 'week' ? w.id === selection.id : w.startDate === selection.startDate,
    )
  // 保存しないまま7日間が過ぎた新しい週は、もう作れないので選び直す
  const expired = selection?.kind === 'new' && !selected && isFinished(selection, today)
  const saved = !selection || expired ? initialWeek(weeks, today) : selected
  const startDate =
    saved?.startDate ??
    (selection?.kind === 'new' && !expired
      ? selection.startDate
      : defaultStartDate(weeks, today))
  const finished = isFinished({ startDate }, today)
  const dates = weekDates(startDate)
  const dishById = new Map(
    (saved ? dishesOfWeek(saved, data.dishes, today) : data.dishes).map((d) => [d.id, d]),
  )
  const meals = saved?.meals ?? []
  const hiddenCount = meals.filter((m) => !dates.includes(m.date)).length

  const previous = weeks.findLast((w) => w.startDate < startDate)
  const next = weeks.find((w) => w.startDate > startDate)

  const select = (target: Selection) => {
    setFailure('')
    onSelect(target)
  }

  /**
   * 今見ている週を選択として固定する。未選択のままだと、開始日を変えたり
   * 日付をまたいだりしたときに、操作の途中で別の週に切り替わってしまう。
   */
  const pin = () => select(saved ? { kind: 'week', id: saved.id } : { kind: 'new', startDate })

  /** action が週のIDを返したら、読み直した後でその週を選ぶ */
  const run = async (action: () => Promise<string | void>) => {
    setFailure('')
    try {
      const weekId = await action()
      await onChanged()
      if (weekId) onSelect({ kind: 'week', id: weekId })
    } catch (error) {
      console.error(error)
      setFailure(
        error instanceof PlanError
          ? error.message
          : '保存できませんでした。もう一度試してください。',
      )
    }
  }

  const toggleDish = (date: string, dishId: string) =>
    run(() => {
      const meal = meals.find((m) => m.date === date && m.dishId === dishId)
      return saved && meal
        ? repository.removeMeal(saved.id, meal.id)
        : repository.addMeal(startDate, date, dishId)
    })

  return (
    <main>
      <header className="bar">
        <h1>献立</h1>
      </header>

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
        {!finished && (
          <button
            type="button"
            onClick={() => {
              pin()
              setChangingStart(true)
            }}
          >
            開始日を変える
          </button>
        )}
      </div>
      {finished && <p className="hint">終わった週です。見るだけで、変更はできません。</p>}
      {!finished && hiddenCount > 0 && (
        <p className="hint">
          この7日間から外れた料理が{hiddenCount}件あります。開始日を戻すと、また出てきます。
        </p>
      )}
      {failure && !pickingDate && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}

      <ul className="days">
        {dates.map((date) => {
          const dayMeals = meals.filter((m) => m.date === date)
          return (
            <li key={date} className="day" aria-label={formatDate(date)}>
              <div className="day-head">
                <h3>
                  {formatDate(date)}
                  {date === today && <span className="today">今日</span>}
                </h3>
                {!finished && (
                  <button
                    type="button"
                    aria-label={`${formatDate(date)}の料理を選ぶ`}
                    onClick={() => {
                      pin()
                      setPickingDate(date)
                    }}
                  >
                    料理を選ぶ
                  </button>
                )}
              </div>
              {finished && dayMeals.length === 0 && <p className="hint">なし</p>}
              {dayMeals.length > 0 && (
                <ul className="meals">
                  {dayMeals.map((meal) => {
                    const name = dishById.get(meal.dishId)?.name ?? ''
                    return (
                      <li key={meal.id} className="meal">
                        <span className="meal-name">{name}</span>
                        {finished || !saved ? (
                          <span>{meal.servings}人分</span>
                        ) : (
                          <span className="stepper">
                            <button
                              type="button"
                              aria-label={`${name}を1人分減らす`}
                              disabled={meal.servings <= 1}
                              onClick={() =>
                                void run(() => repository.changeServings(saved.id, meal.id, -1))
                              }
                            >
                              −
                            </button>
                            <span className="servings-value">{meal.servings}人分</span>
                            <button
                              type="button"
                              aria-label={`${name}を1人分増やす`}
                              disabled={meal.servings >= MAX_SERVINGS}
                              onClick={() =>
                                void run(() => repository.changeServings(saved.id, meal.id, 1))
                              }
                            >
                              ＋
                            </button>
                            <button
                              type="button"
                              className="remove"
                              aria-label={`${name}を外す`}
                              onClick={() => void run(() => repository.removeMeal(saved.id, meal.id))}
                            >
                              ×
                            </button>
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </li>
          )
        })}
      </ul>

      {pickingDate && (
        <DishPicker
          title={`${formatDate(pickingDate)}の料理`}
          dishes={data.dishes}
          chosenIds={new Set(meals.filter((m) => m.date === pickingDate).map((m) => m.dishId))}
          failure={failure}
          onToggle={(dishId) => void toggleDish(pickingDate, dishId)}
          onClose={() => {
            setFailure('')
            setPickingDate(undefined)
          }}
        />
      )}
      {changingStart && (
        <StartDateDialog
          current={startDate}
          problemOf={(date) => startDateProblem(date, weeks, today, saved?.id)}
          onClose={() => setChangingStart(false)}
          onSubmit={(date) => {
            setChangingStart(false)
            if (saved) void run(() => repository.changeStartDate(saved.id, date))
            else select({ kind: 'new', startDate: date })
          }}
        />
      )}
    </main>
  )
}
