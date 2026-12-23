import { useState } from 'react'
import {
  MAX_SERVINGS,
  batchesOf,
  formatDate,
  leftoversAt,
  materialsOfWeek,
  startDateProblem,
  weekDates,
} from '../domain/week'
import { BatchSection } from './BatchSection'
import { DishPicker } from './DishPicker'
import { StartDateDialog } from './StartDateDialog'
import { WeekNav } from './WeekNav'
import { useSelectedWeek, type WeekScreenProps } from './useSelectedWeek'

export function WeekView(props: WeekScreenProps) {
  const { data, today, repository } = props
  const { weeks } = data
  const week = useSelectedWeek(props)
  const { saved, startDate, finished, failure, clearFailure, select, pin, run } = week
  const [pickingDate, setPickingDate] = useState<string>()
  const [pickingBatch, setPickingBatch] = useState(false)
  const [changingStart, setChangingStart] = useState(false)

  const dates = weekDates(startDate)
  const { dishes } = saved ? materialsOfWeek(saved, data, today) : data
  const dishById = new Map(dishes.map((d) => [d.id, d]))
  const meals = saved?.meals ?? []
  const batches = batchesOf(saved)
  const hiddenCount = meals.filter((m) => !dates.includes(m.date)).length

  const toggleDish = (date: string, dishId: string) =>
    run(() => {
      const meal = meals.find((m) => m.date === date && m.dishId === dishId)
      return saved && meal
        ? repository.removeMeal(saved.id, meal.id)
        : repository.addMeal(startDate, date, dishId)
    })

  const toggleBatch = (dishId: string) =>
    run(() => {
      const batch = batches.find((b) => b.dishId === dishId)
      return saved && batch
        ? repository.removeBatch(saved.id, batch.id)
        : repository.addBatch(startDate, dishId)
    })

  return (
    <main>
      <header className="bar">
        <h1>献立</h1>
      </header>

      <WeekNav
        week={week}
        weeks={weeks}
        today={today}
        action={
          !finished && (
            <button
              type="button"
              onClick={() => {
                pin()
                setChangingStart(true)
              }}
            >
              開始日を変える
            </button>
          )
        }
      />
      {!finished && hiddenCount > 0 && (
        <p className="hint">
          この7日間から外れた料理が{hiddenCount}件あります。開始日を戻すと、また出てきます。
        </p>
      )}
      {failure && !pickingDate && !pickingBatch && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}

      <BatchSection
        batches={batches.map((b) => ({ ...b, name: dishById.get(b.dishId)?.name ?? '' }))}
        leftovers={leftoversAt(startDate, weeks, data, today)}
        finished={finished}
        onPick={() => {
          pin()
          setPickingBatch(true)
        }}
        onRemove={(batchId) => {
          if (saved) void run(() => repository.removeBatch(saved.id, batchId))
        }}
        onSetEaten={(batchId, eaten) => {
          if (saved) void run(() => repository.setEaten(saved.id, batchId, eaten))
        }}
        onFinishLeftover={({ weekId, batchId }) =>
          void run(() => repository.setEaten(weekId, batchId, true))
        }
      />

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
            clearFailure()
            setPickingDate(undefined)
          }}
        />
      )}
      {pickingBatch && (
        <DishPicker
          title="作り置きの料理"
          dishes={data.dishes}
          chosenIds={new Set(batches.map((b) => b.dishId))}
          failure={failure}
          onToggle={(dishId) => void toggleBatch(dishId)}
          onClose={() => {
            clearFailure()
            setPickingBatch(false)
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
