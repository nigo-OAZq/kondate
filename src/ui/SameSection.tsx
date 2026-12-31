import { useRef, useState } from 'react'
import { PlanError, type Data, type Repository } from '../data/repository'
import { normalizeText } from '../domain/dishForm'
import { groupsWith, questionsOf, tidyNames, type Question } from '../domain/sameNames'
import type { NameGroup } from '../domain/types'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'
import { QuestionDialog } from './QuestionDialog'
import { isConverting } from './SearchBox'
import { Sheet } from './Sheet'

interface Props {
  data: Data
  repository: Repository
  onChanged(): Promise<void>
}

/** 設定の画面の「同じ物」 */
export function SameSection({ data, repository, onChanged }: Props) {
  const [listing, setListing] = useState(false)
  const [asking, setAsking] = useState<Question>()
  const [editing, setEditing] = useState<{ group?: NameGroup }>()
  const [failure, setFailure] = useState('')

  const { groups } = data.same
  const questions = questionsOf(
    data.same,
    [...data.ingredients, ...data.staples].map((i) => i.name),
  )
  const open = (group?: NameGroup) => {
    setFailure('')
    setEditing({ group })
  }
  const run = async (action: () => Promise<void>) => {
    setFailure('')
    try {
      await action()
      await onChanged()
      setEditing(undefined)
    } catch (error) {
      console.error(error)
      setFailure(
        error instanceof PlanError ? error.message : '保存できませんでした。もう一度試してください。',
      )
    }
  }

  return (
    <>
      <section className="setting">
        <h2>同じ物</h2>
        <p className="hint">
          「しょうゆ」と「醤油」のように、書き方が違っても同じ物として扱う材料です。買い物リストでは、先頭の名前にまとめて出します。
        </p>
        {questions.length > 0 && (
          <>
            <h3 className="picker-group">同じ？（{questions.length}件）</h3>
            <ul className="weights">
              {questions.map((question) => (
                <li key={question.id}>
                  <button type="button" onClick={() => setAsking(question)}>
                    <span className="shop-name">{question.names.join(' と ')}</span>
                    <span className="staple-edit">答える</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <button type="button" onClick={() => setListing(true)}>
          一覧を見る・直す（{groups.length}組）
        </button>
      </section>
      {asking && (
        <QuestionDialog
          question={asking}
          onLater={() => setAsking(undefined)}
          onAnswer={async (isSame) => {
            await repository.answerQuestion(asking.id, isSame)
            await onChanged()
            setAsking(undefined)
          }}
        />
      )}
      {listing && (
        <Sheet title="同じ物" failure="" onClose={() => setListing(false)}>
          <button type="button" className="picker-add" onClick={() => open()}>
            組を追加
          </button>
          <ul className="weights">
            {groups.map((group) => (
              <li key={group.names.join('/')}>
                <button
                  type="button"
                  aria-label={`${group.names.join('、')}の組を編集`}
                  onClick={() => open(group)}
                >
                  <span className="shop-name">{group.names[0]}</span>
                  <span className="shop-amount">{group.names.slice(1).join('、')}</span>
                  <span className="staple-edit">編集</span>
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {editing && (
        <GroupDialog
          group={editing.group}
          groups={groups}
          suggestions={data.ingredients.map((i) => i.name)}
          failure={failure}
          onClose={() => setEditing(undefined)}
          onSubmit={(names, merge) => run(() => repository.saveGroup(names, editing.group, merge))}
          onDelete={(group) => run(() => repository.removeGroup(group))}
        />
      )}
    </>
  )
}

interface DialogProps {
  /** 追加のときは undefined */
  group: NameGroup | undefined
  groups: NameGroup[]
  suggestions: string[]
  failure: string
  onSubmit(names: string[], merge: boolean): Promise<void>
  onDelete(group: NameGroup): Promise<void>
  onClose(): void
}

function GroupDialog({ group, groups, suggestions, failure, onSubmit, onDelete, onClose }: DialogProps) {
  const [names, setNames] = useState(group?.names ?? [])
  const [adding, setAdding] = useState('')
  const [problem, setProblem] = useState('')
  const [asking, setAsking] = useState<'delete' | 'merge'>()
  const busy = useRef(false)
  const title = group ? '同じ物を編集' : '同じ物を追加'
  const shown = problem || failure

  // 「足す」を押し忘れても、書いた名前が消えないようにする
  const all = tidyNames([...names, adding])
  const others = groupsWith(
    // 開いている間に読み直しても、編集中の組だと分かるように、中身で比べる
    groups.filter((g) => g.names.join('/') !== group?.names.join('/')),
    all,
  )
  const add = () => {
    if (normalizeText(adding) === '') return
    setNames(all)
    setAdding('')
    setProblem('')
  }
  const save = async (merge: boolean) => {
    if (busy.current) return
    busy.current = true
    await onSubmit(all, merge)
    busy.current = false
  }

  return (
    <Modal label={title} className="dish-dialog" onClose={onClose}>
      <h2 className="dialog-title">{title}</h2>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (all.length < 2) {
            setProblem('名前を2つ以上入れてください')
            return
          }
          setProblem('')
          if (others.length > 0) setAsking('merge')
          else void save(false)
        }}
      >
        {names.length > 0 && (
          <>
            <p className="hint">印を付けた名前で、買い物リストに出します。</p>
            <ul className="ingredients same-names">
              {names.map((name, index) => (
                <li key={name}>
                  <label>
                    <input
                      type="radio"
                      name="same-label"
                      checked={index === 0}
                      onChange={() => setNames([name, ...names.filter((n) => n !== name)])}
                    />
                    <span>{name}</span>
                  </label>
                  <button
                    type="button"
                    className="remove"
                    aria-label={`${name}を外す`}
                    onClick={() => setNames(names.filter((n) => n !== name))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <datalist id="same-names">
          {suggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <div className="field add-name">
          <input
            value={adding}
            maxLength={50}
            list="same-names"
            aria-label="足す名前"
            placeholder="足す名前"
            onChange={(e) => setAdding(e.target.value)}
            onKeyDown={(e) => {
              // 名前を続けて足せるように、Enterでは保存しない。変換を決めるEnterには何もしない
              if (e.key !== 'Enter' || isConverting(e)) return
              e.preventDefault()
              add()
            }}
          />
          <button type="button" onClick={add}>
            足す
          </button>
        </div>
        {shown && (
          <p className="error" role="alert">
            {shown}
          </p>
        )}
        <div className="dialog-actions">
          {group && (
            <button type="button" className="delete-staple" onClick={() => setAsking('delete')}>
              組をなくす
            </button>
          )}
          <button type="button" onClick={onClose}>
            やめる
          </button>
          <button type="submit" className="primary">
            保存
          </button>
        </div>
      </form>
      {asking === 'merge' && (
        <ConfirmDialog
          message={`ほかの組（${others.map((g) => g.names.join('、')).join('／')}）にある名前が入っています。その組も丸ごと、1つにまとめますか？`}
          confirmLabel="まとめる"
          onClose={() => setAsking(undefined)}
          onConfirm={() => {
            setAsking(undefined)
            void save(true)
          }}
        />
      )}
      {asking === 'delete' && group && (
        <ConfirmDialog
          message={`「${group.names[0]}」の組をなくしますか？ 書き方が違うと、別の物として扱うようになります。料理や常備品は変わりません。`}
          confirmLabel="組をなくす"
          onClose={() => setAsking(undefined)}
          onConfirm={() => {
            setAsking(undefined)
            void onDelete(group)
          }}
        />
      )}
    </Modal>
  )
}
