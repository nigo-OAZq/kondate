import type { Candidate, DishKind } from '../domain/types'
import { kindOrder } from '../domain/kinds'
import { DishName } from './DishDialog'

interface Props {
  /** 料理ごとの候補。items は1回分ずつで、買った分が先 */
  candidates: { dishId: string; name: string; kind: DishKind; items: Candidate[] }[]
  finished: boolean
  /** 料理の中身を開く操作 */
  openerOf(dishId: string): (() => void) | undefined
  onPick(): void
  onAdd(dishId: string): void
  /** 1回分だけ外す */
  onReduce(dishId: string): void
}

/** 日付を決めずに入れておく、今週の副菜と汁物。「副菜・汁物」を押した先の中身 */
export function CandidateSection({
  candidates,
  finished,
  openerOf,
  onPick,
  onAdd,
  onReduce,
}: Props) {
  const sorted = [...candidates].sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind))
  return (
    <>
      {finished && <p className="hint">使わなかった候補です。</p>}
      {!finished && candidates.length === 0 && (
        <p className="hint">日を決めずに入れておけます。材料は買い物リストに入ります。</p>
      )}
      {candidates.length > 0 && (
        <ul className="meals">
          {sorted.map(({ dishId, name, items }) => (
            <li key={dishId} className="meal">
              <DishName name={name} onOpen={openerOf(dishId)} />
              <span className="stepper">
                {!finished && (
                  <button
                    type="button"
                    aria-label={items.length === 1 ? `${name}を候補から外す` : `${name}を1回減らす`}
                    onClick={() => onReduce(dishId)}
                  >
                    −
                  </button>
                )}
                <span className="times">×{items.length}</span>
                {!finished && (
                  <button type="button" aria-label={`${name}を1回増やす`} onClick={() => onAdd(dishId)}>
                    ＋
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!finished && (
        <button type="button" className="picker-add" onClick={onPick}>
          料理を選ぶ
        </button>
      )}
    </>
  )
}
