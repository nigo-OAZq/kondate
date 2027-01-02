import { useRef, useState } from 'react'
import { PlanError, type Data, type Repository } from '../data/repository'
import { namesOf } from '../domain/sameNames'
import { searcher } from '../domain/search'
import { headingFinder, headingLabel, headingsIn } from '../domain/stapleHeadings'
import { STAPLE_STATES, needsBuying } from '../domain/staples'
import type { Remnant, Staple } from '../domain/types'
import { NotFound, SearchBox } from './SearchBox'
import { RemnantDialog } from './RemnantDialog'
import { StapleDialog } from './StapleDialog'

interface Props {
  data: Data
  repository: Repository
  onChanged(): Promise<void>
  /** 追加や編集を保存した後に、onChanged の代わりに呼ぶ */
  onSaved(): Promise<void>
}

export function StaplesView({ data, repository, onChanged, onSaved }: Props) {
  const [editing, setEditing] = useState<Staple | 'new'>()
  const [editingRemnant, setEditingRemnant] = useState<Remnant | 'new'>()
  // 「使い切った」の直後だけ出す「元に戻す」。次の操作をするか、画面を移ると消える
  const [usedUp, setUsedUp] = useState<{ name: string; undo(): Promise<void> }>()
  // 二度押しすると、2回目が「何も消していない」になり、元に戻せなくなる
  const usingUp = useRef(false)
  const [failure, setFailure] = useState('')
  const { staples, remnants } = data
  const [query, setQuery] = useState('')
  const matches = searcher(query, data.same.groups)
  const found = staples.filter((s) => matches([s.name]))
  const foundRemnants = remnants.filter((r) => matches([r.name]))
  const names = namesOf(data.same.groups, data.ingredients)
  const headingOf = headingFinder(names.keyOf)
  const shelves = headingsIn(data.sectionOrder)
    .map((heading) => ({ heading, items: found.filter((s) => headingOf(s) === heading) }))
    .filter(({ items }) => items.length > 0)
  const short = staples.filter(needsBuying).length

  const run = async (action: () => Promise<void>, after = onChanged) => {
    setFailure('')
    setUsedUp(undefined)
    try {
      await action()
      await after()
      return true
    } catch (error) {
      console.error(error)
      setFailure(
        error instanceof PlanError ? error.message : '保存できませんでした。もう一度試してください。',
      )
      return false
    }
  }
  const close = () => {
    setFailure('')
    setEditing(undefined)
    setEditingRemnant(undefined)
  }
  const useUp = async ({ id, name }: Remnant) => {
    if (usingUp.current) return
    usingUp.current = true
    let undo = async () => {}
    if (await run(async () => void (undo = await repository.useUpRemnant(id)))) setUsedUp({ name, undo })
    usingUp.current = false
  }
  // 絞っている間に全部なくなっても、検索の文字を消せるようにする
  const searchable = staples.length + remnants.length > 0 || query !== ''
  const jumps = [
    ...(foundRemnants.length > 0 ? [{ id: 'remnants', label: '使いかけ' }] : []),
    ...shelves.map(({ heading }) => ({ id: `staples-${heading}`, label: headingLabel(heading) })),
  ]
  const addRemnant = (
    <button type="button" className="add-remnant" onClick={() => setEditingRemnant('new')}>
      使いかけを追加
    </button>
  )

  return (
    <main>
      <header className="bar">
        <h1>常備品</h1>
        <button type="button" className="primary" onClick={() => setEditing('new')}>
          常備品を追加
        </button>
      </header>
      {failure && !editing && !editingRemnant && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}
      {searchable && (
        <SearchBox label="常備品を探す" value={query} onChange={setQuery} />
      )}
      {staples.length === 0 ? (
        <p className="empty">まだ常備品がありません。「常備品を追加」から登録してください。</p>
      ) : (
        <p className="left">{short === 0 ? '全部そろっています' : `買い足し ${short}件`}</p>
      )}
      {searchable && found.length + foundRemnants.length === 0 && (
        <NotFound query={query} />
      )}

      {jumps.length > 1 && (
        <nav className="jumps" aria-label="見出しへ飛ぶ">
          {jumps.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => document.getElementById(id)?.scrollIntoView()}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {remnants.length === 0 && query.trim() === '' && addRemnant}
      {foundRemnants.length > 0 && (
        <section id="remnants" className="shop-section">
          <div className="remnants-head">
            <h3>使いかけ</h3>
            {addRemnant}
          </div>
          <ul>
            {foundRemnants.map((remnant) => (
              <li key={remnant.id} className="staple">
                <button
                  type="button"
                  className="staple-name"
                  aria-label={`使いかけの${remnant.name}を編集`}
                  onClick={() => setEditingRemnant(remnant)}
                >
                  <span className="shop-name">{remnant.name}</span>{' '}
                  <span className="shop-amount">{remnant.note}</span>
                </button>
                <button
                  type="button"
                  className="use-up"
                  aria-label={`${remnant.name}を使い切った`}
                  onClick={() => void useUp(remnant)}
                >
                  使い切った
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {shelves.map(({ heading, items }) => (
        <section key={heading} id={`staples-${heading}`} className="shop-section">
          <h3>{headingLabel(heading)}</h3>
          <ul>
            {items.map((staple) => (
              <li key={staple.id} className="staple">
                <button
                  type="button"
                  className="staple-name"
                  aria-label={`${staple.name}を編集`}
                  onClick={() => setEditing(staple)}
                >
                  <span className="shop-name">{staple.name}</span>{' '}
                  <span className="shop-amount">{staple.amount}</span>
                </button>
                <div className="states" role="radiogroup" aria-label={`${staple.name}の残り`}>
                  {STAPLE_STATES.map(({ id, label }) => (
                    <label key={id} className={`state-${id}`}>
                      <input
                        type="radio"
                        name={`state-${staple.id}`}
                        checked={staple.state === id}
                        onChange={() => void run(() => repository.setStapleState(staple.id, id))}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {usedUp && (
        <div className="undo" role="status">
          <span className="undo-text">「{usedUp.name}」を使い切りました</span>
          <button type="button" onClick={() => void run(usedUp.undo)}>
            元に戻す
          </button>
        </div>
      )}
      {editingRemnant && (
        <RemnantDialog
          remnant={editingRemnant === 'new' ? undefined : editingRemnant}
          ingredients={data.ingredients}
          failure={failure}
          onClose={close}
          onSubmit={async (item, base) => {
            if (await run(() => repository.saveRemnant(item, base))) close()
          }}
        />
      )}
      {editing && (
        <StapleDialog
          staple={editing === 'new' ? undefined : editing}
          ingredients={data.ingredients}
          names={names}
          failure={failure}
          onClose={close}
          onSubmit={async (item, base) => {
            if (await run(() => repository.saveStaple(item, base), onSaved)) close()
          }}
          onDelete={async (id) => {
            if (await run(() => repository.removeStaple(id))) close()
          }}
        />
      )}
    </main>
  )
}
