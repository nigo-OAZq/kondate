import { useRef, useState } from 'react'
import type { MealSlot } from '../data/repository'
import {
  allBatches,
  batchMealsOf,
  formatDate,
  groupCandidates,
  leftoversAt,
  materialsOfWeek,
  startDateProblem,
  weekDates,
} from '../domain/week'
import { kindOf, kindOrder } from '../domain/kinds'
import { lastMadeDates } from '../domain/lastMade'
import { BatchSection } from './BatchSection'
import { CandidateSection } from './CandidateSection'
import { ConfirmDialog } from './ConfirmDialog'
import { DishDialog, DishName, type ShownDish } from './DishDialog'
import { DishPicker } from './DishPicker'
import { MoveMealDialog } from './MoveMealDialog'
import { StartDateDialog } from './StartDateDialog'
import { WeekNav } from './WeekNav'
import { useSelectedWeek, type WeekScreenProps } from './useSelectedWeek'

interface Props extends WeekScreenProps {
  /** 新しい料理を登録する画面を開く。保存すると slot に入る */
  onAddDish(slot: MealSlot): void
}

export function WeekView(props: Props) {
  const { data, today, repository } = props
  const { weeks } = data
  const week = useSelectedWeek(props)
  const { saved, startDate, finished, failure, clearFailure, select, pin } = week
  // 送っている途中の変更。全部終わって1つでも失敗していれば false になる
  const sending = useRef<Promise<boolean>>(undefined)
  const [leaving, setLeaving] = useState(false)
  const run = (action: () => Promise<string | void>) => {
    const done = Promise.all([sending.current ?? true, week.run(action)]).then((all) =>
      all.every(Boolean),
    )
    sending.current = done
    void done.then(() => {
      if (sending.current === done) sending.current = undefined
    })
    return done
  }
  /** 直前に選んだ料理の保存に失敗したら、理由が見えるように、選ぶ画面に残る */
  const addDish = async (date?: string, candidate = false) => {
    setLeaving(true)
    const saving = sending.current
    if (saving && !(await saving)) setLeaving(false)
    else props.onAddDish({ weekId: saved?.id, startDate, date, candidate })
  }
  const [pickingDate, setPickingDate] = useState<string>()
  const [pickingBatch, setPickingBatch] = useState(false)
  /** 中身を開いている料理と、それを探す週 */
  const [showing, setShowing] = useState<{ dishId: string; weekId: string | undefined }>()
  const [pickingCandidate, setPickingCandidate] = useState(false)
  const [removingBatch, setRemovingBatch] = useState<string>()
  const [movingId, setMovingId] = useState<string>()
  const [changingStart, setChangingStart] = useState(false)

  const dates = weekDates(startDate)
  const materials = saved ? materialsOfWeek(saved, data, today) : data
  const { dishes } = materials
  const dishById = new Map(dishes.map((d) => [d.id, d]))
  const meals = saved?.meals ?? []
  const batchMeals = batchMealsOf(saved)
  const lastMade = lastMadeDates(weeks, today)
  const made = allBatches(weeks, data, today)
  const madeById = new Map(made.map((b) => [b.id, b]))
  /** 料理の中身。前の週に作った残りは、その週の内容から探す */
  const findDish = (dishId: string, weekId: string | undefined): ShownDish | undefined => {
    const week = weeks.find((w) => w.id === weekId)
    const { dishes, ingredients } = week ? materialsOfWeek(week, data, today) : materials
    const dish = dishes.find((d) => d.id === dishId)
    return dish && { dish, ingredients }
  }
  /** 料理の中身を開く操作。料理が見つからなければ undefined */
  const opener = (dishId: string | undefined, weekId = saved?.id) =>
    dishId !== undefined && findDish(dishId, weekId)
      ? () => setShowing({ dishId, weekId })
      : undefined
  // 開いている間に相手が変えた内容も、そのまま出す
  const shown = showing && findDish(showing.dishId, showing.weekId)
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

  // 相手の古い版のアプリが料理だけを削除したときは、名前が分からないので出さない
  const candidates = groupCandidates(saved, data.shopping).flatMap(({ dishId, items, boughtIds }) => {
    const dish = dishById.get(dishId)
    return dish ? { dishId, name: dish.name, kind: kindOf(dish), items, boughtIds } : []
  })
  /** その日に選べる候補。候補から入れた物は、押すと候補に戻る */
  const candidateChoices = (date: string) => {
    const onDay = meals.filter((m) => m.date === date)
    const used = onDay
      .filter((m) => m.fromCandidates)
      .map(({ dishId }) => ({ dishId, name: dishById.get(dishId)?.name ?? '' }))
    const left = (dishId: string) =>
      candidates.find((c) => c.dishId === dishId)?.items.length ?? 0
    return [
      ...used.map((c) => ({ ...c, left: left(c.dishId), chosen: true })),
      ...candidates
        .filter((c) => !onDay.some((m) => m.dishId === c.dishId))
        .map(({ dishId, name, items }) => ({ dishId, name, left: items.length, chosen: false })),
    ].sort((a, b) => a.name.localeCompare(b.name, 'ja'))
  }
  const toggleCandidate = (date: string, dishId: string) => {
    if (!saved) return
    const meal = meals.find((m) => m.date === date && m.dishId === dishId)
    const candidate = candidates.find((c) => c.dishId === dishId)?.items[0]
    if (meal) void run(() => repository.returnToCandidates(saved.id, meal.id))
    else if (candidate) void run(() => repository.useCandidate(saved.id, date, candidate))
  }
  const removeCandidates = (ids: string[]) => {
    if (saved) void run(() => repository.removeCandidates(saved.id, ids))
  }
  /** 候補の画面で押すと、1回分を入れるか、残りを全部外す */
  const toggleInCandidates = (dishId: string) => {
    const items = candidates.find((c) => c.dishId === dishId)?.items
    if (items) removeCandidates(items.map((c) => c.id))
    else void run(() => repository.addCandidate(startDate, dishId, true))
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

  const moving = meals.find((m) => m.id === movingId)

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
      {failure && !pickingDate && !pickingBatch && !pickingCandidate && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}

      <BatchSection
        batches={batches}
        leftovers={leftovers}
        finished={finished}
        openerOf={(batch) => opener(batch.dishId, batch.weekId)}
        onPick={() => {
          pin()
          setPickingBatch(true)
        }}
        onRemove={askRemoveBatch}
        onSetEaten={({ weekId, id }, eaten) =>
          void run(() => repository.setEaten(weekId, id, eaten))
        }
      />

      <CandidateSection
        candidates={candidates}
        finished={finished}
        openerOf={(dishId) => opener(dishId)}
        onPick={() => {
          pin()
          setPickingCandidate(true)
        }}
        onAdd={(dishId) => void run(() => repository.addCandidate(startDate, dishId))}
        onReduce={(dishId) => {
          const bought = candidates.find((c) => c.dishId === dishId)?.boughtIds ?? []
          if (saved) void run(() => repository.reduceCandidate(saved.id, dishId, bought))
        }}
      />

      <ul className="days">
        {dates.map((date) => {
          const dayMeals = meals.filter((m) => m.date === date)
          const dayBatches = batchMeals.filter((m) => m.date === date)
          const empty = dayMeals.length + dayBatches.length === 0
          const rows = [
            ...dayBatches.map((meal) => {
              const batch = madeById.get(meal.batchId)
              const { name = '', kind = 'main' as const } = batch ?? {}
              return {
                key: meal.id,
                kind,
                node: (
                  <>
                    <DishName name={name} onOpen={opener(batch?.dishId, batch?.weekId)}>
                      <span className="made-in">作り置き</span>
                    </DishName>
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
                  </>
                ),
              }
            }),
            ...dayMeals.map((meal) => {
              const dish = dishById.get(meal.dishId)
              const name = dish?.name ?? ''
              return {
                key: meal.id,
                kind: dish ? kindOf(dish) : ('main' as const),
                node: (
                  <>
                    <DishName name={name} onOpen={opener(meal.dishId)}>
                      {meal.fromCandidates && <span className="made-in">候補から</span>}
                    </DishName>
                    {!finished && saved && (
                      <span className="stepper">
                        <button
                          type="button"
                          className="move"
                          aria-label={`${formatDate(date)}の${name}の日を変える`}
                          onClick={() => {
                            pin()
                            setMovingId(meal.id)
                          }}
                        >
                          日を変える
                        </button>
                        <button
                          type="button"
                          className="remove"
                          aria-label={meal.fromCandidates ? `${name}を候補に戻す` : `${name}を外す`}
                          onClick={() =>
                            void run(() =>
                              meal.fromCandidates
                                ? repository.returnToCandidates(saved.id, meal.id)
                                : repository.removeMeal(saved.id, meal.id),
                            )
                          }
                        >
                          ×
                        </button>
                      </span>
                    )}
                  </>
                ),
              }
            }),
          ].sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind))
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
                  {rows.map(({ key, kind, node }) => (
                    <li key={key} className={kind === 'main' ? 'meal' : 'meal minor'}>
                      {node}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>

      {pickingDate && (
        <DishPicker
          title={`${formatDate(pickingDate)}の料理`}
          candidates={candidateChoices(pickingDate)}
          onToggleCandidate={(dishId) => toggleCandidate(pickingDate, dishId)}
          // 候補にある料理を下からも選ぶと、材料が二重になるので出さない
          dishes={data.dishes.filter(
            (d) => !candidateChoices(pickingDate).some((c) => c.dishId === d.id),
          )}
          batches={batchChoices(pickingDate)}
          onToggleBatch={(batchId) => void toggleBatchMeal(pickingDate, batchId)}
          chosenIds={new Set(meals.filter((m) => m.date === pickingDate).map((m) => m.dishId))}
          lastMade={lastMade}
          today={today}
          failure={failure}
          onToggle={(dishId) => void toggleDish(pickingDate, dishId)}
          leaving={leaving}
          onAdd={() => void addDish(pickingDate)}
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
          lastMade={lastMade}
          today={today}
          failure={failure}
          onToggle={toggleBatch}
          leaving={leaving}
          onAdd={() => void addDish()}
          onClose={() => {
            clearFailure()
            setPickingBatch(false)
          }}
        />
      )}
      {pickingCandidate && (
        <DishPicker
          title="今週の副菜・汁物"
          dishes={data.dishes.filter((d) => kindOf(d) !== 'main')}
          chosenIds={new Set(candidates.map((c) => c.dishId))}
          lastMade={lastMade}
          today={today}
          failure={failure}
          onToggle={toggleInCandidates}
          leaving={leaving}
          onAdd={() => void addDish(undefined, true)}
          onClose={() => {
            clearFailure()
            setPickingCandidate(false)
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
      {shown && <DishDialog {...shown} onClose={() => setShowing(undefined)} />}
      {moving && saved && (
        <MoveMealDialog
          name={dishById.get(moving.dishId)?.name ?? ''}
          dates={dates}
          current={moving.date}
          taken={meals.filter((m) => m.dishId === moving.dishId).map((m) => m.date)}
          onClose={() => setMovingId(undefined)}
          onMove={(date) => {
            setMovingId(undefined)
            void run(() => repository.moveMeal(saved.id, moving.id, date))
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
