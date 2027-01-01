import { useState, type ReactNode } from 'react'
import { groupByKind } from '../domain/kinds'
import { formatAgo, sortByLastMade } from '../domain/lastMade'
import { searcher } from '../domain/search'
import type { Dish, NameGroup } from '../domain/types'
import { Modal } from './Modal'
import { NotFound, SearchBox } from './SearchBox'

interface Props {
  title: string
  dishes: Dish[]
  /** 検索で見る文字 */
  wordsOf(dish: Dish): string[]
  groups: NameGroup[]
  /** 料理ごとの、前に作った日 */
  lastMade: Map<string, string>
  today: string
  /** 一覧の上に出す作り置き */
  batches?: { id: string; name: string; madeIn: string; chosen: boolean; words: string[] }[]
  onToggleBatch?(batchId: string): void
  /** 一番上に出す、今週の副菜・汁物の候補。left は、まだ日付に入れていない回数 */
  candidates?: { dishId: string; name: string; left: number; chosen: boolean; words: string[] }[]
  onToggleCandidate?(dishId: string): void
  chosenIds: Set<string>
  /** 選んだ料理のすぐ下に出す、「どちらでもいい」材料を選ぶ所 */
  choiceOf(dishId: string): ReactNode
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
  wordsOf,
  groups,
  lastMade,
  today,
  batches: allBatches = [],
  candidates: allCandidates = [],
  chosenIds,
  choiceOf,
  failure,
  onToggle,
  onToggleBatch,
  onToggleCandidate,
  onAdd,
  leaving,
  onClose,
}: Props) {
  // 過ぎた日の献立を選ぶと前に作った日も変わる。押している間に並びが動かないように、開いたときのまま使う
  const [last] = useState(lastMade)
  const [query, setQuery] = useState('')
  const matches = searcher(query, groups)
  const candidates = allCandidates.filter((c) => matches(c.words))
  const batches = allBatches.filter((b) => matches(b.words))
  const found = dishes.filter((d) => matches(wordsOf(d)))
  const isEmpty = dishes.length + allCandidates.length + allBatches.length === 0
  return (
    <Modal label={title} className="picker" onClose={onClose}>
      <header className="picker-head">
        <h2>{title}</h2>
        <button type="button" className="primary" disabled={leaving} onClick={onClose}>
          完了
        </button>
        {!isEmpty && (
          <SearchBox label="料理名か材料で探す" value={query} onChange={setQuery} />
        )}
        {failure && (
          <p className="error" role="alert">
            {failure}
          </p>
        )}
      </header>
      {candidates.length > 0 && (
        <>
          <h3 className="picker-group">今週の候補から（材料はもう買い物に入っています）</h3>
          <ul className="picker-list" aria-label="今週の候補から">
            {candidates.map(({ dishId, name, left, chosen }) => (
              <li key={dishId}>
                <label className="picker-item">
                  <input
                    type="checkbox"
                    checked={chosen}
                    onChange={() => onToggleCandidate?.(dishId)}
                  />
                  <span>
                    {name}
                    <span className="made-in">{left > 0 ? `あと${left}回分` : '残りなし'}</span>
                  </span>
                </label>
                {chosen && choiceOf(dishId)}
              </li>
            ))}
          </ul>
        </>
      )}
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
        </>
      )}
      {candidates.length + batches.length > 0 && found.length > 0 && <h3 className="picker-group">新しく作る</h3>}
      <button type="button" className="picker-add" disabled={leaving} onClick={onAdd}>
        料理を追加
      </button>
      {dishes.length === 0 && query.trim() === '' ? (
        <p className="empty">料理がありません。「料理を追加」から登録してください。</p>
      ) : found.length === 0 ? (
        // 上の候補か作り置きに見つかった物があれば、何も言わない
        candidates.length + batches.length === 0 && <NotFound query={query} />
      ) : (
        groupByKind(sortByLastMade(found, last)).map((group) => (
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
                    <span>
                      {dish.name}
                      {last.has(dish.id) && (
                        <span className="made-in">{formatAgo(last.get(dish.id)!, today)}</span>
                      )}
                    </span>
                  </label>
                  {chosenIds.has(dish.id) && choiceOf(dish.id)}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </Modal>
  )
}
