import { useState } from 'react'
import { buildLines, formatLine, shoppingOf } from '../domain/shopping'
import { splitLines, stapleRows } from '../domain/staples'
import { SECTIONS, type ExtraItem } from '../domain/types'
import { materialsOfWeek } from '../domain/week'
import { ConfirmDialog } from './ConfirmDialog'
import { ExtraDialog } from './ExtraDialog'
import { SectionOrderDialog } from './SectionOrderDialog'
import { WeekNav } from './WeekNav'
import { useSelectedWeek, type WeekScreenProps } from './useSelectedWeek'

const LABELS = new Map(SECTIONS.map((s) => [s.id, s.label]))

export function ShoppingView(props: WeekScreenProps) {
  const { data, today, repository } = props
  const week = useSelectedWeek(props)
  const { saved, startDate, finished, failure, clearFailure, pin, run } = week
  const [dialog, setDialog] = useState<'extra' | 'order'>()
  const [removing, setRemoving] = useState<ExtraItem>()

  const shopping = shoppingOf(saved)
  const { extras } = shopping
  const materials = saved ? materialsOfWeek(saved, data, today) : data
  const allLines = saved ? buildLines(saved, materials.dishes, materials.ingredients) : []
  const { listed: lines, home } = splitLines(allLines, shopping, data.staples, finished)
  const homeNames = [...new Set(home.map((l) => l.name))]
  const staples = stapleRows(data.staples, shopping.bought, finished)
  const rows = [...lines, ...staples, ...extras]
  const total = rows.length
  const left = rows.filter((r) => !r.checked).length

  const close = () => {
    clearFailure()
    setDialog(undefined)
  }

  return (
    <main>
      <header className="bar">
        <h1>買い物</h1>
        {!finished && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              pin()
              setDialog('extra')
            }}
          >
            手で足す
          </button>
        )}
      </header>

      <WeekNav
        week={week}
        weeks={data.weeks}
        today={today}
        action={
          <button type="button" onClick={() => setDialog('order')}>
            売り場の順番
          </button>
        }
      />
      {failure && !dialog && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}
      {total > 0 && <p className="left">{left === 0 ? '全部チェック済み' : `残り ${left}件`}</p>}
      {total === 0 && homeNames.length === 0 && (
        <p className="empty">
          {finished
            ? '買う物はありませんでした。'
            : '買う物はまだありません。献立で料理を選ぶと、材料がここに並びます。'}
        </p>
      )}

      {data.sectionOrder.map((section) => {
        const sectionLines = lines.filter((l) => l.line.section === section)
        const sectionExtras = extras.filter((e) => e.section === section)
        const sectionStaples = staples.filter((s) => s.section === section)
        if (sectionLines.length + sectionStaples.length + sectionExtras.length === 0) return null
        return (
          <section key={section} className="shop-section">
            <h3>{LABELS.get(section)}</h3>
            <ul>
              {sectionLines.map(({ line, checked, increasedFrom }) => (
                <li key={line.key} className="shop-line">
                  <label className={checked ? 'checked' : undefined}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={finished}
                      onChange={(e) => {
                        const next = e.target.checked
                        if (saved) void run(() => repository.setChecked(saved.id, line, next))
                      }}
                    />
                    <span className="shop-text">
                      <span className="shop-name">{line.name}</span>{' '}
                      <span className="shop-amount">{formatLine(line)}</span>
                      {increasedFrom && !finished && (
                        <span className="increased">
                          {increasedFrom}でチェックした後に増えました
                        </span>
                      )}
                    </span>
                  </label>
                  {!finished && (
                    <button
                      type="button"
                      className="side"
                      aria-label={`${line.name}は家にある`}
                      onClick={() => {
                        if (saved) void run(() => repository.setAtHome(saved.id, line.name, true))
                      }}
                    >
                      家にある
                    </button>
                  )}
                </li>
              ))}
              {sectionStaples.map((staple) => (
                <li key={staple.id} className="shop-line">
                  <label className={staple.checked ? 'checked' : undefined}>
                    <input
                      type="checkbox"
                      checked={staple.checked}
                      disabled={finished}
                      onChange={(e) => {
                        const next = e.target.checked
                        void run(() => repository.setStapleBought(startDate, staple.id, next))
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
                      disabled={finished}
                      onChange={(e) => {
                        const next = e.target.checked
                        if (saved) void run(() => repository.setExtraChecked(saved.id, extra.id, next))
                      }}
                    />
                    <span className="shop-text">
                      <span className="shop-name">{extra.name}</span>{' '}
                      <span className="shop-amount">{extra.amount}</span>
                    </span>
                  </label>
                  {!finished && (
                    <button
                      type="button"
                      className="side"
                      aria-label={`${extra.name}を削除`}
                      onClick={() => setRemoving(extra)}
                    >
                      削除
                    </button>
                  )}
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
            {homeNames.map((name) => (
              <li key={name} className="shop-line">
                <span className="shop-text">
                  <span className="shop-name">{name}</span>{' '}
                  <span className="shop-amount">
                    {home
                      .filter((l) => l.name === name)
                      .map(formatLine)
                      .join('、')}
                  </span>
                </span>
                {!finished && (
                  <button
                    type="button"
                    className="side"
                    aria-label={`${name}をリストに戻す`}
                    onClick={() => {
                      if (saved) void run(() => repository.setAtHome(saved.id, name, false))
                    }}
                  >
                    戻す
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {dialog === 'extra' && (
        <ExtraDialog
          failure={failure}
          onClose={close}
          onSubmit={async (item) => {
            if (await run(() => repository.addExtra(startDate, item))) close()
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
      {removing && saved && (
        <ConfirmDialog
          message={`「${removing.name}」をリストから削除しますか？`}
          confirmLabel="削除する"
          onClose={() => setRemoving(undefined)}
          onConfirm={() => {
            setRemoving(undefined)
            void run(() => repository.removeExtra(saved.id, removing.id))
          }}
        />
      )}
    </main>
  )
}
