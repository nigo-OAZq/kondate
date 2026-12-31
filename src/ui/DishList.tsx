import { useState } from 'react'
import { formatQuantity } from '../domain/dishForm'
import { groupByKind } from '../domain/kinds'
import { searcher, wordsOf } from '../domain/search'
import type { Dish, Ingredient, NameGroup } from '../domain/types'
import { NotFound, SearchBox } from './SearchBox'

interface Props {
  dishes: Dish[]
  ingredients: Ingredient[]
  groups: NameGroup[]
  onAdd(): void
  onEdit(dish: Dish): void
}

export function DishList({ dishes, ingredients, groups, onAdd, onEdit }: Props) {
  const nameById = new Map(ingredients.map((i) => [i.id, i.name]))
  const [query, setQuery] = useState('')
  const matches = searcher(query, groups)
  const found = dishes.filter((d) => matches(wordsOf(d, ingredients)))
  return (
    <main>
      <header className="bar">
        <h1>料理</h1>
        <button type="button" className="primary" onClick={onAdd}>
          料理を追加
        </button>
      </header>
      {dishes.length > 0 && (
        <SearchBox label="料理名か材料で探す" value={query} onChange={setQuery} />
      )}
      {dishes.length === 0 ? (
        <p className="empty">まだ料理がありません。「料理を追加」から登録してください。</p>
      ) : found.length === 0 ? (
        <NotFound query={query} />
      ) : (
        groupByKind(found).map((group) => (
          <section key={group.id} className="dish-group">
            <h2>{group.label}</h2>
            <ul className="dishes">
              {group.dishes.map((dish) => (
                <li key={dish.id}>
                  <button type="button" className="dish" onClick={() => onEdit(dish)}>
                    <span className="dish-name">{dish.name}</span>
                    <span className="dish-items">
                      {dish.items
                        .map((i) => `${nameById.get(i.ingredientId) ?? ''} ${formatQuantity(i.quantity)}`)
                        .join('、')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </main>
  )
}
