import { useRef, useState } from 'react'
import { PlanError, type Data, type Repository } from '../data/repository'
import { localPeriod } from '../data/shoppingPeriod'
import {
  activePeriod,
  buildRows,
  formatLine,
  partsToSetAside,
  sourcesOf,
  type Period,
  type ShoppingRow,
} from '../domain/shopping'
import { namesOf } from '../domain/sameNames'
import { groupSlots, type Slot } from '../domain/choices'
import { remnantMarks } from '../domain/remnants'
import { stapleRows } from '../domain/staples'
import { SECTIONS, type ExtraItem } from '../domain/types'
import { formatDate } from '../domain/week'
import { ChoiceDialog } from './ChoiceSection'
import { ConfirmDialog } from './ConfirmDialog'
import { ExtraDialog } from './ExtraDialog'
import { PeriodDialog } from './PeriodDialog'
import { RemnantMarks } from './RemnantMarks'
import { SectionOrderDialog } from './SectionOrderDialog'

interface Props {
  data: Data
  today: string
  repository: Repository
  onChanged(): Promise<void>
}

const LABELS = new Map(SECTIONS.map((s) => [s.id, s.label]))

const describe = (period: Period | undefined) =>
  period
    ? `${period.from ? formatDate(period.from) : '今日'}〜${period.to ? formatDate(period.to) : ''}の献立の分`
    : '今日からの献立の分（全部）'

export function ShoppingView({ data, today, repository, onChanged }: Props) {
  const [failure, setFailure] = useState('')
  const [dialog, setDialog] = useState<'extra' | 'order' | 'period'>()
  const [removing, setRemoving] = useState<ExtraItem>()
  const [saved, setSaved] = useState(localPeriod.get)
  /** 「選ぶ」を押した行の、どちらでもいい材料 */
  const [choosing, setChoosing] = useState<Slot[]>()
  // 消した直後だけ出す「元に戻す」。次の操作をするか、画面を移ると消える
  const [removed, setRemoved] = useState<{ count: number; undo(): Promise<void> }>()
  // 二度押しすると、2回目が「何も消していない」になり、元に戻せなくなる
  const clearing = useRef(false)

  const period = activePeriod(saved, today)
  const { extras, bought } = data.shopping
  const { listed, home } = buildRows(
    sourcesOf(data.weeks, today, period),
    data,
    data.shopping,
    data.staples,
  )
  const names = namesOf(data.same.groups, data.ingredients)
  /** 使いかけの印。献立の材料の行にだけ付ける */
  const marksOf = (rows: ShoppingRow[]) => [
    ...new Set(rows.flatMap((r) => remnantMarks(r.options ?? [r.name], data.remnants, names.keyOf))),
  ]
  const homeNames = [...new Set(home.map((r) => r.name))]
  const staples = stapleRows(data.staples, bought)
  const rows = [...listed, ...staples, ...extras]
  const left = rows.filter((r) => !r.checked).length
  const done = rows.length - left

  const run = async (action: () => Promise<void>) => {
    setFailure('')
    setRemoved(undefined)
    try {
      await action()
      await onChanged()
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
    setDialog(undefined)
  }

  const removeChecked = async () => {
    if (clearing.current) return
    clearing.current = true
    let undo = async () => {}
    const ok = await run(async () => {
      undo = await repository.removeChecked({
        parts: listed.filter((r) => r.checked).flatMap((r) => r.parts),
        stapleIds: staples.filter((s) => s.checked).map((s) => s.id),
        extraIds: extras.filter((e) => e.checked).map((e) => e.id),
      })
    })
    if (ok) setRemoved({ count: done, undo })
    clearing.current = false
  }

  const choiceButton = (name: string, rows: ShoppingRow[]) => {
    const slots = rows.flatMap((r) => r.parts).flatMap((p) => p.slots)
    if (slots.length === 0) return null
    const label = groupSlots(slots).every((g) => g.chosen === null) ? '選ぶ' : '選び直す'
    return (
      <button
        type="button"
        className="choose"
        aria-label={`${name}の候補から${label}`}
        onClick={() => setChoosing(slots)}
      >
        {label}
      </button>
    )
  }

  return (
    <main>
      <header className="bar">
        <h1>買い物</h1>
        <button type="button" className="primary" onClick={() => setDialog('extra')}>
          手で足す
        </button>
      </header>

      <div className="shop-tools">
        <h2>{describe(period)}</h2>
        <button type="button" onClick={() => setDialog('period')}>
          期間を絞る
        </button>
        <button type="button" onClick={() => setDialog('order')}>
          売り場の順番
        </button>
      </div>
      {failure && !dialog && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}
      {rows.length > 0 && (
        <div className="shop-count">
          <p className="left">{left === 0 ? '全部チェック済み' : `残り ${left}件`}</p>
          {done > 0 && (
            <button type="button" onClick={() => void removeChecked()}>
              チェックした物を削除
            </button>
          )}
        </div>
      )}
      {rows.length === 0 && homeNames.length === 0 && (
        <p className="empty">
          {period
            ? 'この期間に買う物はありません。'
            : '買う物はありません。献立で料理を選ぶと、材料がここに並びます。'}
        </p>
      )}

      {data.sectionOrder.map((section) => {
        const sectionRows = listed.filter((r) => r.section === section)
        const sectionExtras = extras.filter((e) => e.section === section)
        const sectionStaples = staples.filter((s) => s.section === section)
        if (sectionRows.length + sectionStaples.length + sectionExtras.length === 0) return null
        return (
          <section key={section} className="shop-section">
            <h3>{LABELS.get(section)}</h3>
            <ul>
              {sectionRows.map((row) => (
                <li key={row.key} className="shop-line">
                  <label className={row.checked ? 'checked' : undefined}>
                    <input
                      type="checkbox"
                      checked={row.checked}
                      onChange={(e) => {
                        const next = e.target.checked
                        void run(() => repository.setChecked(row.parts, next))
                      }}
                    />
                    <span className="shop-text">
                      <span className="shop-name">{row.name}</span>{' '}
                      <span className="shop-amount">{formatLine(row)}</span>
                      {row.added && <span className="increased">チェックした後に増えた分</span>}
                      <RemnantMarks marks={marksOf([row])} />
                    </span>
                  </label>
                  {choiceButton(row.name, [row])}
                  <button
                    type="button"
                    className="side"
                    aria-label={`${row.name}は家にある`}
                    onClick={() =>
                      void run(() =>
                        repository.setAtHome(partsToSetAside(row, listed), true),
                      )
                    }
                  >
                    家にある
                  </button>
                </li>
              ))}
              {sectionStaples.map((staple) => (
                <li key={staple.id} className="shop-line">
                  <label className={staple.checked ? 'checked' : undefined}>
                    <input
                      type="checkbox"
                      checked={staple.checked}
                      onChange={(e) => {
                        const next = e.target.checked
                        void run(() => repository.setStapleBought(staple.id, next))
                      }}
                    />
                    <span className="shop-text">
                      <span className="shop-name">{staple.name}</span>{' '}
                      <span className="shop-amount">{staple.amount}</span>
                    </span>
                    <span className="staple-mark">常備品</span>
                  </label>
                </li>
              ))}
              {sectionExtras.map((extra) => (
                <li key={extra.id} className="shop-line">
                  <label className={extra.checked ? 'checked' : undefined}>
                    <input
                      type="checkbox"
                      checked={extra.checked}
                      onChange={(e) => {
                        const next = e.target.checked
                        void run(() => repository.setExtraChecked(extra.id, next))
                      }}
                    />
                    <span className="shop-text">
                      <span className="shop-name">{extra.name}</span>{' '}
                      <span className="shop-amount">{extra.amount}</span>
                    </span>
                  </label>
                  <button
                    type="button"
                    className="side"
                    aria-label={`${extra.name}を削除`}
                    onClick={() => setRemoving(extra)}
                  >
                    削除
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}

      {homeNames.length > 0 && (
        <section className="shop-section at-home">
          <h3>家にある物</h3>
          <ul>
            {homeNames.map((name) => {
              const same = home.filter((r) => r.name === name)
              const stocked = same.find((r) => r.stocked?.length)?.stocked
              return (
                <li key={name} className="shop-line">
                  <span className="shop-text">
                    <span className="shop-name">{name}</span>{' '}
                    <span className="shop-amount">{same.map(formatLine).join('、')}</span>
                    {stocked && <span className="made-in">{stocked.join('と')}がある</span>}
                    <RemnantMarks marks={marksOf(same)} />
                  </span>
                  {choiceButton(name, same)}
                  <button
                    type="button"
                    className="side"
                    aria-label={`${name}をリストに戻す`}
                    onClick={() =>
                      void run(() =>
                        repository.setAtHome(
                          same.flatMap((r) => r.parts),
                          false,
                        ),
                      )
                    }
                  >
                    戻す
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {removed && (
        <div className="undo" role="status">
          {removed.count}件を削除しました
          <button type="button" onClick={() => void run(removed.undo)}>
            元に戻す
          </button>
        </div>
      )}

      {choosing && (
        <ChoiceDialog
          slots={choosing}
          shopping={data.shopping}
          names={names}
          remnants={data.remnants}
          onClose={() => setChoosing(undefined)}
          onChoose={(picks) => {
            // 選ぶと行が移るので、閉じてリストを見せる
            setChoosing(undefined)
            void run(() => repository.choose(picks))
          }}
        />
      )}
      {dialog === 'extra' && (
        <ExtraDialog
          failure={failure}
          onClose={close}
          onSubmit={async (item) => {
            if (await run(() => repository.addExtra(item))) close()
          }}
        />
      )}
      {dialog === 'period' && (
        <PeriodDialog
          current={period}
          today={today}
          onClose={close}
          onSubmit={(next) => {
            localPeriod.set(next)
            setSaved(next)
            setRemoved(undefined)
            close()
          }}
        />
      )}
      {dialog === 'order' && (
        <SectionOrderDialog
          order={data.sectionOrder}
          failure={failure}
          onMove={(id, step) => void run(() => repository.moveSection(id, step))}
          onClose={close}
        />
      )}
      {removing && (
        <ConfirmDialog
          message={`「${removing.name}」をリストから削除しますか？`}
          confirmLabel="削除する"
          onClose={() => setRemoving(undefined)}
          onConfirm={() => {
            setRemoving(undefined)
            void run(() => repository.removeExtra(removing.id))
          }}
        />
      )}
    </main>
  )
}
