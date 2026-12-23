import { useCallback, useEffect, useState } from 'react'
import type { Repository } from '../data/repository'
import type { Dish, DishDraft, Ingredient } from '../domain/types'
import { DishForm } from './DishForm'
import { DishList } from './DishList'

type View = { name: 'list' } | { name: 'form'; dish?: Dish }

export function App({ repository }: { repository: Promise<Repository> }) {
  const [data, setData] = useState<{ dishes: Dish[]; ingredients: Ingredient[] }>()
  const [loadFailed, setLoadFailed] = useState(false)
  const [view, setView] = useState<View>({ name: 'list' })

  const reload = useCallback(async () => {
    setData(await (await repository).load())
  }, [repository])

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
  if (!data) return <main aria-busy="true" />

  if (view.name === 'form') {
    const { dish } = view
    return (
      <DishForm
        dish={dish}
        ingredients={data.ingredients}
        onSave={async (draft: DishDraft) => {
          await (await repository).saveDish(draft)
          await reload()
          show({ name: 'list' })
        }}
        onDelete={
          dish &&
          (async () => {
            await (await repository).deleteDish(dish.id)
            await reload()
            show({ name: 'list' })
          })
        }
        onCancel={() => show({ name: 'list' })}
      />
    )
  }

  return (
    <DishList
      dishes={data.dishes}
      ingredients={data.ingredients}
      onAdd={() => show({ name: 'form' })}
      onEdit={(dish) => show({ name: 'form', dish })}
    />
  )
}
