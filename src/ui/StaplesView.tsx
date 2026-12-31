import { useState } from 'react'
import { PlanError, type Data, type Repository } from '../data/repository'
import { namesOf } from '../domain/sameNames'
import { searcher } from '../domain/search'
import { headingFinder, headingLabel, headingsIn } from '../domain/stapleHeadings'
import { STAPLE_STATES, needsBuying } from '../domain/staples'
import type { Staple } from '../domain/types'
import { NotFound, SearchBox } from './SearchBox'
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
  const [failure, setFailure] = useState('')
  const { staples } = data
  const [query, setQuery] = useState('')
  const matches = searcher(query, data.same.groups)
  const found = staples.filter((s) => matches([s.name]))
  const names = namesOf(data.same.groups, data.ingredients)
  const headingOf = headingFinder(names.keyOf)
  const short = staples.filter(needsBuying).length

  const run = async (action: () => Promise<void>, after = onChanged) => {
    setFailure('')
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
  }

  return (
    <main>
      <header className="bar">
        <h1>常備品</h1>
        <button type="button" className="primary" onClick={() => setEditing('new')}>
          常備品を追加
        </button>
      </header>
      <p className="hint">
        「少ない」か「なくなった」にすると、買い物リストに出ます。買ってチェックすると「ある」に戻ります。
      </p>
      {failure && !editing && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}
      {staples.length === 0 ? (
        <p className="empty">まだ常備品がありません。「常備品を追加」から登録してください。</p>
      ) : (
        <>
          <SearchBox label="常備品を探す" value={query} onChange={setQuery} />
          <p className="left">{short === 0 ? '全部そろっています' : `買い足し ${short}件`}</p>
          {found.length === 0 && <NotFound query={query} />}
        </>
      )}

      {headingsIn(data.sectionOrder).map((heading) => {
        const items = found.filter((s) => headingOf(s) === heading)
        if (items.length === 0) return null
        return (
          <section key={heading} className="shop-section">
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
                    <span className="staple-edit">編集</span>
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
        )
      })}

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
