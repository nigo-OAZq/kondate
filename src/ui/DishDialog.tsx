import { useEffect, useRef, type ReactNode } from 'react'
import { formatQuantity } from '../domain/dishForm'
import { joinNames, namesIn } from '../domain/choices'
import { isLink } from '../domain/link'
import type { Names } from '../domain/sameNames'
import { remnantMarks } from '../domain/remnants'
import type { Dish, Ingredient, Remnant } from '../domain/types'
import { Modal } from './Modal'
import { RemnantMarks } from './RemnantMarks'

/** 料理と、その材料の名前を調べるための一覧 */
export interface ShownDish {
  dish: Dish
  ingredients: Ingredient[]
}

interface Props extends ShownDish {
  /** 「どちらでもいい」材料で選んだ名前。キーは DishItem の id */
  chosen: Map<string, string>
  names: Names
  /** 材料に印を付ける使いかけ。終わった週では渡さない */
  remnants?: Remnant[] | undefined
  failure: string
  /** 「どちらでもいい」材料を選ぶ所。選べないときは渡さない */
  choice?: ReactNode
  onClose(): void
}

/** 献立で料理名を押したときに出す、材料、メモ、元のレシピ */
export function DishDialog({ dish, ingredients, chosen, names, remnants = [], failure, choice, onClose }: Props) {
  // 何もしないと、一番下のボタンが選ばれ、長い料理では下まで送られた状態で開く
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus(), [])
  const byId = new Map(ingredients.map((i) => [i.id, i]))
  return (
    <Modal label={dish.name} className="dish-dialog" onClose={onClose}>
      <h2 ref={title} tabIndex={-1} className="dialog-title">
        {dish.name}
      </h2>
      {dish.items.length === 0 ? (
        <p className="hint">材料は登録されていません。</p>
      ) : (
        <ul className="ingredients" aria-label="材料">
          {dish.items.map((item) => {
            const pick = chosen.get(item.id)
            const materials = pick === undefined ? namesIn(item, byId, names) : [pick]
            return (
              <li key={item.id}>
                <span>
                  {joinNames(materials)}
                  <RemnantMarks marks={remnantMarks(materials, remnants, names.keyOf)} />
                </span>
                <span className="shop-amount">{formatQuantity(item.quantity)}</span>
              </li>
            )
          })}
        </ul>
      )}
      {choice}
      {failure && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}
      {dish.memo && <p className="memo">{dish.memo}</p>}
      {isLink(dish.url) && (
        <a className="open-link" href={dish.url} target="_blank" rel="noopener noreferrer">
          元のレシピを開く
        </a>
      )}
      <div className="dialog-actions">
        <button type="button" onClick={onClose}>
          閉じる
        </button>
      </div>
    </Modal>
  )
}

/** 押すと中身が出る料理名。料理が見つからなければ、ただの文字 */
export function DishName({
  name,
  onOpen,
  children,
}: {
  name: string
  onOpen?: (() => void) | undefined
  children?: ReactNode
}) {
  if (!onOpen) {
    return (
      <span className="meal-name">
        {name}
        {children}
      </span>
    )
  }
  return (
    <button type="button" className="meal-name" aria-label={`${name}の材料とメモを見る`} onClick={onOpen}>
      {name}
      {children}
    </button>
  )
}
