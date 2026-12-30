import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Data, MealSlot, Repository } from '../data/repository'
import type { ReadRecipe, RecipeSource } from '../domain/recipe'
import type { Dish } from '../domain/types'
import { formatDate, hasJustFinished, initialWeek, isPlanned, localToday } from '../domain/week'
import { DishForm } from './DishForm'
import { DishList } from './DishList'
import { Icon } from './Icon'
import { SettingsView } from './SettingsView'
import { StaplesView } from './StaplesView'
import { SyncNotice } from './SyncNotice'
import { ShoppingView } from './ShoppingView'
import { WeekView } from './WeekView'
import { isIosBrowser } from './device'
import type { Selection, WeekScreenProps } from './useSelectedWeek'

type View =
  /** scrollY は、料理の登録から戻ったときの位置 */
  | { name: 'week'; scrollY?: number }
  | { name: 'shopping' }
  | { name: 'staples' }
  | { name: 'dishes' }
  | { name: 'settings' }
  /** addTo は、献立から開いたときに、保存した料理を入れる場所 */
  | { name: 'form'; dish?: Dish; addTo?: MealSlot; back: View }

const TABS = [
  { name: 'week', label: '献立' },
  { name: 'shopping', label: '買い物' },
  { name: 'staples', label: '常備品' },
  { name: 'dishes', label: '料理' },
  { name: 'settings', label: '設定' },
] as const

interface Props {
  repository: Promise<Repository>
  onLogOut(): Promise<void>
  /** スクショからレシピを読み取る */
  onRead(source: RecipeSource): Promise<ReadRecipe>
}

export function App({ repository: opening, onLogOut, onRead }: Props) {
  // today も一緒に持ち、日付をまたいで画面に戻ったときに更新する
  const [state, setState] = useState<{ repository: Repository; data: Data; today: string }>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [view, setView] = useState<View>({ name: 'week' })
  const [selection, setSelection] = useState<Selection>()
  // 見ている週が終わって次へ進んだ回数。画面を作り直し、前の週のダイアログを閉じるために使う
  const [advanced, setAdvanced] = useState(0)
  const [iosBrowser] = useState(isIosBrowser)
  const latest = useRef<{ today?: string; selection?: Selection }>({})

  const select = useCallback((next: Selection | undefined) => {
    latest.current.selection = next
    setSelection(next)
  }, [])

  const reload = useCallback(async () => {
    const repository = await opening
    const data = await repository.load()
    const today = localToday()
    const { today: previousToday, selection: current } = latest.current
    latest.current.today = today
    if (previousToday === undefined) {
      // 開いた直後は、最後に見ていた週から始める
      if (data.lastWeekId) select({ kind: 'week', id: data.lastWeekId })
    } else if (current) {
      // まだ保存していない新しい週も、終わったら同じように次へ進む
      const week = current.kind === 'new' ? current : data.weeks.find((w) => w.id === current.id)
      if (week && hasJustFinished(week, previousToday, today)) {
        select(undefined)
        setAdvanced((n) => n + 1)
      }
    }
    // 相手が手前の週を作っても見ている週が変わらないように、選ぶ前でも決めておく
    const shown = latest.current.selection
    if (!shown || (shown.kind === 'week' && !data.weeks.some((w) => w.id === shown.id))) {
      const first = initialWeek(data.weeks, today)
      select(first && { kind: 'week', id: first.id })
    }
    setState({ repository, data, today })
  }, [opening, select])

  useEffect(() => {
    reload().catch((error: unknown) => {
      console.error(error)
      setLoadFailed(true)
    })
  }, [reload])

  // 相手やほかのタブの変更が届いたら読み直す
  useEffect(() => {
    let stop: (() => void) | undefined
    let current = true
    opening
      .then((repository) => {
        if (current) stop = repository.subscribe(() => void reload().catch(console.error))
      })
      .catch(() => {}) // 開けなかったことは、上の読み込みで知らせる
    return () => {
      current = false
      stop?.()
    }
  }, [opening, reload])

  // 日付をまたいで画面に戻ったときのために、読み直す
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') reload().catch(console.error)
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    // 開いたまま日付をまたいだときも、終わった週から次へ進めるようにする
    const timer = setInterval(() => {
      if (latest.current.today && latest.current.today !== localToday()) refresh()
    }, 30_000)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [reload])

  useLayoutEffect(() => {
    window.scrollTo(0, (view.name === 'week' && view.scrollY) || 0)
  }, [view])

  if (loadFailed) {
    return (
      <main>
        <p className="error" role="alert">
          データを開けませんでした。アプリを開き直してください。
        </p>
      </main>
    )
  }
  if (!state) {
    return (
      <main aria-busy="true">
        <p className="empty">データを読み込んでいます。初めて使うときは、電波のある所で開いてください。</p>
      </main>
    )
  }
  const { repository, data, today } = state

  const selectWeek = (next: Selection) => {
    select(next)
    // 覚えられなくても操作は続けられるので、画面には出さない
    if (next.kind === 'week') repository.rememberWeek(next.id).catch(console.error)
  }

  if (view.name === 'form') {
    const { dish, addTo, back } = view
    return (
      <>
        <SyncNotice {...repository.status()} />
        <DishForm
          dish={dish}
          initialKind={addTo?.candidate ? 'side' : 'main'}
          ingredients={data.ingredients}
          planned={!!dish && isPlanned(dish.id, data.weeks, today)}
          note={
            addTo &&
            `保存すると、${addTo.candidate ? '今週の副菜・汁物の候補' : addTo.date ? `${formatDate(addTo.date)}の献立` : 'この週の作り置き'}にも入ります。`
          }
          onRead={dish ? undefined : onRead}
          onSave={async (draft) => {
            const weekId = await repository.saveDish(draft, addTo)
            await reload()
            if (weekId) selectWeek({ kind: 'week', id: weekId })
            setView(back)
          }}
          onDelete={
            dish &&
            (async () => {
              await repository.deleteDish(dish.id, dish.updatedAt)
              await reload()
              setView(back)
            })
          }
          onCancel={() => setView(back)}
        />
      </>
    )
  }

  const weekProps: WeekScreenProps = {
    data,
    today,
    repository,
    selection,
    onSelect: selectWeek,
    onChanged: reload,
  }

  return (
    <div className="with-tabs">
      <SyncNotice {...repository.status()} />
      {iosBrowser && view.name !== 'settings' && (
        <p className="banner">
          ホーム画面に追加して使ってください。
          <button type="button" onClick={() => setView({ name: 'settings' })}>
            やり方
          </button>
        </p>
      )}
      {view.name === 'week' && (
        <WeekView
          key={advanced}
          {...weekProps}
          onAddDish={(addTo) =>
            setView({ name: 'form', addTo, back: { name: 'week', scrollY: window.scrollY } })
          }
        />
      )}
      {view.name === 'shopping' && (
        <ShoppingView data={data} today={today} repository={repository} onChanged={reload} />
      )}
      {view.name === 'staples' && (
        <StaplesView data={data} repository={repository} onChanged={reload} />
      )}
      {view.name === 'dishes' && (
        <DishList
          dishes={data.dishes}
          ingredients={data.ingredients}
          onAdd={() => setView({ name: 'form', back: { name: 'dishes' } })}
          onEdit={(dish) => setView({ name: 'form', dish, back: { name: 'dishes' } })}
        />
      )}
      {view.name === 'settings' && (
        <SettingsView
          data={data}
          repository={repository}
          onLogOut={onLogOut}
          onChanged={reload}
          onReplaced={() => {
            // 前のデータの週を選んだままにせず、開いた直後と同じ状態から始める
            latest.current.today = undefined
            select(undefined)
            return reload()
          }}
        />
      )}
      <nav className="tabs" aria-label="画面の切り替え">
        {TABS.map((tab) => (
          <button
            key={tab.name}
            type="button"
            aria-current={view.name === tab.name ? 'page' : undefined}
            onClick={() => setView({ name: tab.name } as View)}
          >
            <Icon name={tab.name} filled={view.name === tab.name} />
            {tab.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
