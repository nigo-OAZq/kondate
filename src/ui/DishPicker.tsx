import type { Dish } from '../domain/types'
import { Modal } from './Modal'

interface Props {
  title: string
  dishes: Dish[]
  chosenIds: Set<string>
  failure: string
  onToggle(dishId: string): void
  onClose(): void
}

export function DishPicker({ title, dishes, chosenIds, failure, onToggle, onClose }: Props) {
  return (
    <Modal label={title} className="picker" onClose={onClose}>
      <header className="picker-head">
        <h2>{title}</h2>
        <button type="button" className="primary" onClick={onClose}>
          完了
        </button>
      </header>
      {failure && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}
      {dishes.length === 0 ? (
        <p className="empty">料理がありません。「料理」から登録してください。</p>
      ) : (
        <ul className="picker-list">
          {dishes.map((dish) => (
            <li key={dish.id}>
              <label className="picker-item">
                <input
                  type="checkbox"
                  checked={chosenIds.has(dish.id)}
                  onChange={() => onToggle(dish.id)}
                />
                <span>{dish.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
