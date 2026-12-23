import { useCallback, useEffect, useState } from 'react'
import type { Data, Repository } from '../data/repository'
import type { Dish } from '../domain/types'
import { isPlanned, localToday } from '../domain/week'
import { DishForm } from './DishForm'
import { DishList } from './DishList'
import { WeekView, type Selection } from './WeekView'

type View = { name: 'week' } | { name: 'dishes' } | { name: 'form'; dish?: Dish }

export function App({ repository: opening }: { repository: Promise<Repository> }) {
  // today も一緒に持ち、日付をまたいで画面に戻ったときに更新する
  const [state, setState] = useState<{ repository: Repository; data: Data; today: string }>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [view, setView] = useState<View>({ name: 'week' })
  const [selection, setSelection] = useState<Selection>()

  const reload = useCallback(async () => {
    const repository = await opening
    const data = await repository.load()
    setState({ repository, data, today: localToday() })
  }, [opening])

  useEffect(() => {
    reload().catch((error: unknown) => {
      console.error(error)
      setLoadFailed(true)
    })
  }, [reload])

  // 別のタブで変えた内容を古いデータで上書きしないよう、画面に戻ったら読み直す
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') reload().catch(console.error)
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [reload])

  const show = (next: View) => {
    setView(next)
    window.scrollTo(0, 0)
  }

  if (loadFailed) {
    return (
      <main>
        <p className="error" role="alert">
          データを開けませんでした。アプリを開き直してください。
        </p>
      </main>
    )
  }
  if (!state) return <main aria-busy="true" />
  const { repository, data, today } = state

  if (view.name === 'form') {
    const { dish } = view
    return (
      <DishForm
        dish={dish}
        ingredients={data.ingredients}
        planned={!!dish && isPlanned(dish.id, data.weeks, today)}
        onSave={async (draft) => {
          await repository.saveDish(draft)
          await reload()
          show({ name: 'dishes' })
        }}
        onDelete={
          dish &&
          (async () => {
            await repository.deleteDish(dish.id)
            await reload()
            show({ name: 'dishes' })
          })
        }
        onCancel={() => show({ name: 'dishes' })}
      />
    )
  }

  return (
    <div className="with-tabs">
      {view.name === 'week' ? (
        <WeekView
          data={data}
          today={today}
          repository={repository}
          selection={selection}
          onSelect={setSelection}
          onChanged={reload}
        />
      ) : (
        <DishList
          dishes={data.dishes}
          ingredients={data.ingredients}
          onAdd={() => show({ name: 'form' })}
          onEdit={(dish) => show({ name: 'form', dish })}
        />
      )}
      <nav className="tabs" aria-label="画面の切り替え">
        <button
          type="button"
          aria-current={view.name === 'week' ? 'page' : undefined}
          onClick={() => show({ name: 'week' })}
        >
          献立
        </button>
        <button
          type="button"
          aria-current={view.name === 'dishes' ? 'page' : undefined}
          onClick={() => show({ name: 'dishes' })}
        >
          料理
        </button>
      </nav>
    </div>
  )
}
