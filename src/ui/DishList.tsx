import { formatQuantity } from '../domain/dishForm'
import { groupByKind } from '../domain/kinds'
import type { Dish, Ingredient } from '../domain/types'

interface Props {
  dishes: Dish[]
  ingredients: Ingredient[]
  onAdd(): void
  onEdit(dish: Dish): void
}

export function DishList({ dishes, ingredients, onAdd, onEdit }: Props) {
  const nameById = new Map(ingredients.map((i) => [i.id, i.name]))
  return (
    <main>
      <header className="bar">
        <h1>料理</h1>
        <button type="button" className="primary" onClick={onAdd}>
          料理を追加
        </button>
      </header>
      {dishes.length === 0 ? (
        <p className="empty">まだ料理がありません。「料理を追加」から登録してください。</p>
      ) : (
        groupByKind(dishes).map((group) => (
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
