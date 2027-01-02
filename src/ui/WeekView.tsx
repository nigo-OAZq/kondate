import { useRef, useState } from 'react'
import type { MealSlot } from '../data/repository'
import {
  allBatches,
  batchMealsOf,
  defaultStartDate,
  formatDate,
  groupCandidates,
  isFinished,
  leftoversAt,
  materialsOfWeek,
  startDateProblem,
  weekDates,
  weekEnd,
} from '../domain/week'
import { kindOf, kindOrder } from '../domain/kinds'
import { lastMadeDates } from '../domain/lastMade'
import { stockedKeys, slotsOf } from '../domain/choices'
import { namesOf as sameNamesOf } from '../domain/sameNames'
import { BatchSection } from './BatchSection'
import { wordsOf } from '../domain/search'
import { ChoiceSection } from './ChoiceSection'
import { CandidateSection } from './CandidateSection'
import { ConfirmDialog } from './ConfirmDialog'
import { DishDialog, DishName, type ShownDish } from './DishDialog'
import { DishPicker } from './DishPicker'
import { MoveMealDialog } from './MoveMealDialog'
import { Sheet } from './Sheet'
import { StartDateDialog } from './StartDateDialog'
import { WeekNav } from './WeekNav'
import { useSelectedWeek, type WeekScreenProps } from './useSelectedWeek'
import catChef from './images/cat-chef.webp'

interface Showing {
  dishId: string
  weekId: string | undefined
  /** その料理の、献立や作り置きのID。「どちらでもいい」材料で選んだ物を調べる */
  sourceIds: string[]
  /** 選んだ物を見せるだけで、変えられないか */
  fixed: boolean
}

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
  /** 押した先を開いている所 */
  const [opened, setOpened] = useState<
    { kind: 'week' | 'batches' | 'candidates' } | { kind: 'day'; date: string }
  >()
  const [pickingDate, setPickingDate] = useState<string>()
  const [pickingBatch, setPickingBatch] = useState(false)
  /** 中身を開いている料理と、それを探す週 */
  const [showing, setShowing] = useState<Showing>()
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
  const opener = (
    dishId: string | undefined,
    sourceIds: string[],
    { weekId = saved?.id, fixed = finished }: { weekId?: string | undefined; fixed?: boolean } = {},
  ) =>
    dishId !== undefined && findDish(dishId, weekId)
      ? () => setShowing({ dishId, weekId, sourceIds, fixed })
      : undefined
  const names = sameNamesOf(data.same.groups, data.ingredients)
  const stocked = stockedKeys(data.staples, names)
  const slotsIn = (dishId: string, sourceIds: string[], weekId = saved?.id) => {
    const found = findDish(dishId, weekId)
    return found
      ? sourceIds.flatMap((id) =>
          slotsOf(id, found.dish, found.ingredients, data.shopping.choices, names, stocked),
        )
      : []
  }
  const choiceSection = (dishId: string, sourceIds: string[], weekId = saved?.id) => {
    const slots = slotsIn(dishId, sourceIds, weekId)
    return slots.length === 0 ? undefined : (
      <ChoiceSection
        slots={slots}
        shopping={data.shopping}
        names={names}
        remnants={data.remnants}
        onChoose={(picks) => void run(() => repository.choose(picks))}
      />
    )
  }
  // 開いている間に相手が変えた内容も、そのまま出す
  const shown = showing && findDish(showing.dishId, showing.weekId)
  const shownWeek = showing && weeks.find((w) => w.id === showing.weekId)
  /** 全部の回で同じ物を選んでいれば、その名前 */
  const shownChoices = () => {
    const chosen = new Map<string, string>()
    if (!showing) return chosen
    const slots = slotsIn(showing.dishId, showing.sourceIds, showing.weekId)
    for (const { itemId, chosen: key, options } of slots) {
      const same = slots.every((s) => s.itemId !== itemId || s.chosen === key)
      const name = options.find((o) => o.key === key)?.name
      if (same && name !== undefined) chosen.set(itemId, name)
    }
    return chosen
  }
  const batches = made.filter((b) => b.weekId === saved?.id)
  const leftovers = leftoversAt(startDate, made)
  const hiddenCount = [...meals, ...batchMeals].filter((m) => !dates.includes(m.date)).length
  /** 選ぶ画面の検索で見る文字 */
  const wordsIn = (dishId: string, weekId: string | undefined, name: string) => {
    const found = findDish(dishId, weekId)
    return found ? wordsOf(found.dish, found.ingredients) : [name]
  }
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
        words: wordsIn(b.dishId, b.weekId, b.name),
      }))
  }

  // 相手の古い版のアプリが料理だけを削除したときは、名前が分からないので出さない
  const candidates = groupCandidates(saved, data.shopping).flatMap(({ dishId, items, boughtIds }) => {
    const dish = dishById.get(dishId)
    return dish ? { dishId, name: dish.name, kind: kindOf(dish), items, boughtIds } : []
  })
  const candidateIds = (dishId: string) =>
    (candidates.find((c) => c.dishId === dishId)?.items ?? []).map((c) => c.id)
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
    ]
      .map((c) => ({ ...c, words: wordsIn(c.dishId, saved?.id, c.name) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ja'))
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

  /** その日の料理。主菜、副菜、汁物の順。node は、日を押した先に出す行 */
  const rowsOf = (date: string) => {
    const dayMeals = meals.filter((m) => m.date === date)
    const dayBatches = batchMeals.filter((m) => m.date === date)
    return [
      ...dayBatches.map((meal) => {
        const batch = madeById.get(meal.batchId)
        const { name = '', kind = 'main' as const } = batch ?? {}
        return {
          key: meal.id,
          kind,
          name,
          node: (
            <>
              <DishName name={name} onOpen={opener(batch?.dishId, batch ? [batch.id] : [], {
                  weekId: batch?.weekId,
                  fixed: true,
                })}>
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
          name,
          node: (
            <>
              <DishName name={name} onOpen={opener(meal.dishId, [meal.id])}>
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
  }

  const moving = meals.find((m) => m.id === movingId)
  const picking = !!pickingDate || pickingBatch || pickingCandidate
  const open = (target: NonNullable<typeof opened>) => {
    pin()
    setOpened(target)
  }
  const close = () => {
    clearFailure()
    setOpened(undefined)
  }
  const pick = (date: string) => {
    pin()
    setPickingDate(date)
  }

  return (
    <main className="week">
      <WeekNav week={week} onOpen={() => open({ kind: 'week' })} />
      {!finished && hiddenCount > 0 && (
        <p className="hint">
          この7日間から外れた料理が{hiddenCount}件あります。開始日を戻すと、また出てきます。
        </p>
      )}
      {failure && !opened && !picking && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}

      <button type="button" className="week-card" onClick={() => open({ kind: 'batches' })}>
        <b>作り置き</b>
        <span>
          {[
            ...batches.map((b) => (b.eaten ? `${b.name}（食べきった）` : b.name)),
            ...leftovers.map((b) => `${b.name}（残り）`),
          ].join('・') || 'なし'}
        </span>
      </button>
      {!(finished && candidates.length === 0) && (
        <button type="button" className="week-card" onClick={() => open({ kind: 'candidates' })}>
          <b>副菜・汁物</b>
          <span>
            {[...candidates]
              .sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind))
              .map((c) => `${c.name} ×${c.items.length}`)
              .join('・') || 'なし'}
          </span>
        </button>
      )}

      <ul className="days">
        {dates.map((date) => {
          const rows = rowsOf(date)
          const namesOf = (main: boolean) =>
            rows
              .filter((row) => (row.kind === 'main') === main && row.name)
              .map((row) => row.name)
              .join('・')
          const mains = namesOf(true)
          const minors = namesOf(false)
          const empty = rows.length === 0
          const [, day, weekday] = /\/(\d+)\((.)\)/.exec(formatDate(date))!
          const label = `${formatDate(date)}${date === today ? '（今日）' : ''}`
          const content = (
            <>
              <span className="day-date">
                <b>{day}</b>
                {weekday}
              </span>
              <span className="day-dishes">
                {mains && <span className="day-main">{mains}</span>}
                {minors && <span className="day-minor">{minors}</span>}
                {empty && <span className="day-empty">{finished ? 'なし' : '＋ 料理を選ぶ'}</span>}
              </span>
            </>
          )
          return (
            <li key={date} className={date === today ? 'day is-today' : 'day'}>
              {finished && empty ? (
                <div className="day-row">{content}</div>
              ) : (
                <button
                  type="button"
                  className="day-row"
                  aria-label={
                    empty
                      ? `${label}の料理を選ぶ`
                      : `${label} ${[mains, minors].filter(Boolean).join('・')}`
                  }
                  onClick={() => (empty ? pick(date) : open({ kind: 'day', date }))}
                >
                  {content}
                </button>
              )}
            </li>
          )
        })}
      </ul>
      <div className="week-art">
        <img src={catChef} alt="" />
      </div>

      {opened?.kind === 'week' && (
        <Sheet
          title={`${formatDate(startDate)}〜${formatDate(weekEnd(startDate))}`}
          failure={failure}
          onClose={close}
        >
          {!finished && (
            <button
              type="button"
              className="picker-add"
              onClick={() => {
                close()
                setChangingStart(true)
              }}
            >
              開始日を変える
            </button>
          )}
          <button
            type="button"
            className="picker-add"
            disabled={!saved}
            onClick={() => {
              close()
              select({ kind: 'new', startDate: defaultStartDate(weeks, today) })
            }}
          >
            新しい週
          </button>
        </Sheet>
      )}
      {opened?.kind === 'batches' && (
        <Sheet title="作り置き" failure={picking ? '' : failure} onClose={close}>
          <BatchSection
            batches={batches}
            leftovers={leftovers}
            finished={finished}
            openerOf={(batch) =>
              opener(batch.dishId, [batch.id], {
                weekId: batch.weekId,
                fixed: finished || batch.weekId !== saved?.id,
              })
            }
            onPick={() => setPickingBatch(true)}
            onRemove={askRemoveBatch}
            onSetEaten={({ weekId, id }, eaten) =>
              void run(() => repository.setEaten(weekId, id, eaten))
            }
          />
        </Sheet>
      )}
      {opened?.kind === 'candidates' && (
        <Sheet title="今週の副菜・汁物" failure={picking ? '' : failure} onClose={close}>
          <CandidateSection
            candidates={candidates}
            finished={finished}
            openerOf={(dishId) => opener(dishId, candidateIds(dishId))}
            onPick={() => setPickingCandidate(true)}
            onAdd={(dishId) => void run(() => repository.addCandidate(startDate, dishId))}
            onReduce={(dishId) => {
              const bought = candidates.find((c) => c.dishId === dishId)?.boughtIds ?? []
              if (saved) void run(() => repository.reduceCandidate(saved.id, dishId, bought))
            }}
          />
        </Sheet>
      )}
      {opened?.kind === 'day' && (
        <Sheet
          title={`${formatDate(opened.date)}の献立`}
          failure={picking ? '' : failure}
          onClose={close}
        >
          <ul className="meals">
            {rowsOf(opened.date).map(({ key, kind, node }) => (
              <li key={key} className={kind === 'main' ? 'meal' : 'meal minor'}>
                {node}
              </li>
            ))}
          </ul>
          {!finished && (
            <button type="button" className="picker-add" onClick={() => pick(opened.date)}>
              料理を選ぶ
            </button>
          )}
        </Sheet>
      )}

      {pickingDate && (
        <DishPicker
          title={`${formatDate(pickingDate)}の料理`}
          wordsOf={(dish) => wordsOf(dish, data.ingredients)}
          groups={data.same.groups}
          candidates={candidateChoices(pickingDate)}
          onToggleCandidate={(dishId) => toggleCandidate(pickingDate, dishId)}
          // 候補にある料理を下からも選ぶと、材料が二重になるので出さない
          dishes={data.dishes.filter(
            (d) => !candidateChoices(pickingDate).some((c) => c.dishId === d.id),
          )}
          batches={batchChoices(pickingDate)}
          onToggleBatch={(batchId) => void toggleBatchMeal(pickingDate, batchId)}
          chosenIds={new Set(meals.filter((m) => m.date === pickingDate).map((m) => m.dishId))}
          choiceOf={(dishId) =>
            choiceSection(
              dishId,
              meals.filter((m) => m.date === pickingDate && m.dishId === dishId).map((m) => m.id),
            )
          }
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
          wordsOf={(dish) => wordsOf(dish, data.ingredients)}
          groups={data.same.groups}
          dishes={data.dishes}
          chosenIds={new Set(batches.map((b) => b.dishId))}
          choiceOf={(dishId) =>
            choiceSection(
              dishId,
              batches.filter((b) => b.dishId === dishId).map((b) => b.id),
            )
          }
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
          wordsOf={(dish) => wordsOf(dish, data.ingredients)}
          groups={data.same.groups}
          dishes={data.dishes.filter((d) => kindOf(d) !== 'main')}
          chosenIds={new Set(candidates.map((c) => c.dishId))}
          choiceOf={(dishId) => choiceSection(dishId, candidateIds(dishId))}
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
      {shown && (
        <DishDialog
          {...shown}
          chosen={shownChoices()}
          names={names}
          remnants={shownWeek && isFinished(shownWeek, today) ? undefined : data.remnants}
          failure={failure}
          choice={
            showing.fixed
              ? undefined
              : choiceSection(showing.dishId, showing.sourceIds, showing.weekId)
          }
          onClose={() => {
            clearFailure()
            setShowing(undefined)
          }}
        />
      )}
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
