import { groupByKind } from '../domain/kinds'
import type { Dish } from '../domain/types'
import { Modal } from './Modal'

interface Props {
  title: string
  dishes: Dish[]
  /** 一覧の上に出す作り置き */
  batches?: { id: string; name: string; madeIn: string; chosen: boolean }[]
  onToggleBatch?(batchId: string): void
  chosenIds: Set<string>
  failure: string
  onToggle(dishId: string): void
  /** 新しい料理を登録する画面を開く */
  onAdd(): void
  /** その画面へ移る前に、選んだ料理の保存を待っているか */
  leaving: boolean
  onClose(): void
}

export function DishPicker({
  title,
  dishes,
  batches = [],
  chosenIds,
  failure,
  onToggle,
  onToggleBatch,
  onAdd,
  leaving,
  onClose,
}: Props) {
  return (
    <Modal label={title} className="picker" onClose={onClose}>
      <header className="picker-head">
        <h2>{title}</h2>
        <button type="button" className="primary" disabled={leaving} onClick={onClose}>
          完了
        </button>
        {failure && (
          <p className="error" role="alert">
            {failure}
          </p>
        )}
      </header>
      {batches.length > 0 && (
        <>
          <h3 className="picker-group">作り置きから（材料は買い物に足さない）</h3>
          <ul className="picker-list" aria-label="作り置きから">
            {batches.map((batch) => (
              <li key={batch.id}>
                <label className="picker-item">
                  <input
                    type="checkbox"
                    checked={batch.chosen}
                    onChange={() => onToggleBatch?.(batch.id)}
                  />
                  <span>
                    {batch.name}
                    <span className="made-in">{batch.madeIn}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <h3 className="picker-group">新しく作る</h3>
        </>
      )}
      <button type="button" className="picker-add" disabled={leaving} onClick={onAdd}>
        料理を追加
      </button>
      {dishes.length === 0 ? (
        <p className="empty">料理がありません。「料理を追加」から登録してください。</p>
      ) : (
        groupByKind(dishes).map((group) => (
          <section key={group.id} aria-label={group.label}>
            <h3 className="picker-kind">{group.label}</h3>
            <ul className="picker-list">
              {group.dishes.map((dish) => (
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
          </section>
        ))
      )}
    </Modal>
  )
}
