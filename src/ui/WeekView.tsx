import { useState } from 'react'
import {
  MAX_SERVINGS,
  allBatches,
  batchMealsOf,
  formatDate,
  leftoversAt,
  materialsOfWeek,
  startDateProblem,
  weekDates,
} from '../domain/week'
import { BatchSection } from './BatchSection'
import { ConfirmDialog } from './ConfirmDialog'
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
  const [removingBatch, setRemovingBatch] = useState<string>()
  const [changingStart, setChangingStart] = useState(false)

  const dates = weekDates(startDate)
  const { dishes } = saved ? materialsOfWeek(saved, data, today) : data
  const dishById = new Map(dishes.map((d) => [d.id, d]))
  const meals = saved?.meals ?? []
  const batchMeals = batchMealsOf(saved)
  const made = allBatches(weeks, data, today)
  const madeById = new Map(made.map((b) => [b.id, b]))
  const batches = made.filter((b) => b.weekId === saved?.id)
  const leftovers = leftoversAt(startDate, made)
  const hiddenCount = [...meals, ...batchMeals].filter((m) => !dates.includes(m.date)).length
  /** その日に選べる作り置き。食べきった分は、もう入れてある日にだけ外せるように出す */
  const batchChoices = (date: string) => {
    const chosen = new Set(batchMeals.filter((m) => m.date === date).map((m) => m.batchId))
    const usable = new Set([...batches.filter((b) => !b.eaten), ...leftovers].map((b) => b.id))
    return made
      .filter((b) => chosen.has(b.id) || usable.has(b.id))
      .map((b) => ({
        id: b.id,
        name: b.name,
        madeIn: b.weekId === saved?.id ? 'この週の分' : `${formatDate(b.weekStart)}からの週の分`,
        chosen: chosen.has(b.id),
      }))
  }

  const toggleDish = (date: string, dishId: string) =>
    run(() => {
      const meal = meals.find((m) => m.date === date && m.dishId === dishId)
      return saved && meal
        ? repository.removeMeal(saved.id, meal.id)
        : repository.addMeal(startDate, date, dishId)
    })

  const removeBatch = (batchId: string) => {
    if (saved) void run(() => repository.removeBatch(saved.id, batchId))
  }
  /** 日付に入れてある作り置きは、確認してから外す */
  const askRemoveBatch = (batchId: string) => {
    if (weeks.some((w) => batchMealsOf(w).some((m) => m.batchId === batchId))) {
      setRemovingBatch(batchId)
    } else removeBatch(batchId)
  }

  const toggleBatch = (dishId: string) => {
    const batch = batches.find((b) => b.dishId === dishId)
    if (batch) askRemoveBatch(batch.id)
    else void run(() => repository.addBatch(startDate, dishId))
  }

  const toggleBatchMeal = (date: string, batchId: string) =>
    run(() => {
      const meal = batchMeals.find((m) => m.date === date && m.batchId === batchId)
      return saved && meal
        ? repository.removeBatchMeal(saved.id, meal.id)
        : repository.addBatchMeal(startDate, date, batchId)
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
        batches={batches}
        leftovers={leftovers}
        finished={finished}
        onPick={() => {
          pin()
          setPickingBatch(true)
        }}
        onRemove={askRemoveBatch}
        onSetEaten={({ weekId, id }, eaten) =>
          void run(() => repository.setEaten(weekId, id, eaten))
        }
      />

      <ul className="days">
        {dates.map((date) => {
          const dayMeals = meals.filter((m) => m.date === date)
          const dayBatches = batchMeals.filter((m) => m.date === date)
          const empty = dayMeals.length + dayBatches.length === 0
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
              {finished && empty && <p className="hint">なし</p>}
              {!empty && (
                <ul className="meals">
                  {dayBatches.map((meal) => {
                    const name = madeById.get(meal.batchId)?.name ?? ''
                    return (
                      <li key={meal.id} className="meal">
                        <span className="meal-name">
                          {name}
                          <span className="made-in">作り置き</span>
                        </span>
                        {!finished && saved && (
                          <span className="stepper">
                            <button
                              type="button"
                              className="remove"
                              aria-label={`${formatDate(date)}から作り置きの${name}を外す`}
                              onClick={() =>
                                void run(() => repository.removeBatchMeal(saved.id, meal.id))
                              }
                            >
                              ×
                            </button>
                          </span>
                        )}
                      </li>
                    )
                  })}
                  {dayMeals.map((meal) => {
                    const name = dishById.get(meal.dishId)?.name ?? ''
                    return (
                      <li key={meal.id} className="meal">
                        <span className="meal-name">{name}</span>
                        {finished || !saved ? (
                          <span>{meal.servings}人分</span>
                        ) : (
                          <span className="stepper">
                            <span className="servings-stepper">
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
                            </span>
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
          batches={batchChoices(pickingDate)}
          onToggleBatch={(batchId) => void toggleBatchMeal(pickingDate, batchId)}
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
          onToggle={toggleBatch}
          onClose={() => {
            clearFailure()
            setPickingBatch(false)
          }}
        />
      )}
      {removingBatch && (
        <ConfirmDialog
          message={`「${madeById.get(removingBatch)?.name ?? ''}」は日付の献立にも入れてあります。作り置きから外すと、そちらからも外れます。`}
          confirmLabel="外す"
          onClose={() => setRemovingBatch(undefined)}
          onConfirm={() => {
            setRemovingBatch(undefined)
            removeBatch(removingBatch)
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
