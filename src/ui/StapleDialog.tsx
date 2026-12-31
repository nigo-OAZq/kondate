import { useRef, useState } from 'react'
import { normalizeText } from '../domain/dishForm'
import type { Names } from '../domain/sameNames'
import { STAPLE_GROUPS, headingFinder, headingLabel, isStapleGroup } from '../domain/stapleHeadings'
import { SECTIONS, type Ingredient, type SectionId, type Staple } from '../domain/types'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'

interface Props {
  /** 追加のときは undefined */
  staple: Staple | undefined
  ingredients: Ingredient[]
  names: Names
  failure: string
  onSubmit(item: Pick<Staple, 'name' | 'amount' | 'section' | 'heading'>, base?: Staple): Promise<void>
  onDelete(id: string): Promise<void>
  onClose(): void
}

export function StapleDialog({ staple, ingredients, names, failure, onSubmit, onDelete, onClose }: Props) {
  const [name, setName] = useState(staple?.name ?? '')
  const [amount, setAmount] = useState(staple?.amount ?? '')
  // 自分で選ぶまでは、登録済みの材料と同じ売り場にする
  const [section, setSection] = useState<SectionId | undefined>(staple?.section)
  const shownSection = section ?? names.sectionOf(name) ?? 'pantry'
  // 知らない見出しは「自動」と出すが、選び直すまでは消さない
  const [heading, setHeading] = useState(staple?.heading)
  const shownHeading = heading === 'section' || isStapleGroup(heading) ? heading : ''
  const autoHeading = headingFinder(names.keyOf)({ name, section: shownSection })
  const [nameMissing, setNameMissing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const busy = useRef(false)

  const title = staple ? '常備品を編集' : '常備品を追加'
  return (
    <Modal label={title} onClose={onClose}>
      <h2 className="dialog-title">{title}</h2>
      <form
        noValidate
        onSubmit={async (event) => {
          event.preventDefault()
          if (normalizeText(name) === '') {
            setNameMissing(true)
            return
          }
          // 二度押しで2つ入らないようにする
          if (busy.current) return
          busy.current = true
          await onSubmit({ name, amount, section: shownSection, heading }, staple)
          busy.current = false
        }}
      >
        <datalist id="staple-names">
          {ingredients.map((i) => (
            <option key={i.id} value={i.name} />
          ))}
        </datalist>
        <label className="field">
          <span>名前</span>
          <input
            value={name}
            maxLength={50}
            list="staple-names"
            aria-invalid={nameMissing}
            onChange={(e) => {
              setName(e.target.value)
              setNameMissing(false)
            }}
          />
          {nameMissing && <span className="error">名前を入れてください</span>}
        </label>
        <label className="field">
          <span>買う量（なくてもよい）</span>
          <input
            value={amount}
            maxLength={20}
            placeholder="1袋、1パックなど"
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label className="field">
          <span>売り場</span>
          <select value={shownSection} onChange={(e) => setSection(e.target.value as SectionId)}>
            {SECTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>常備品タブの見出し</span>
          <select value={shownHeading} onChange={(e) => setHeading(e.target.value || undefined)}>
            <option value="">自動（{headingLabel(autoHeading)}）</option>
            {STAPLE_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
            <option value="section">売り場と同じ（{headingLabel(shownSection)}）</option>
          </select>
        </label>
        {failure && (
          <p className="error" role="alert">
            {failure}
          </p>
        )}
        <div className="dialog-actions">
          {staple && (
            <button type="button" className="delete-staple" onClick={() => setDeleting(true)}>
              削除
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
      {deleting && staple && (
        <ConfirmDialog
          message={`「${staple.name}」を常備品から削除しますか？`}
          confirmLabel="削除する"
          onClose={() => setDeleting(false)}
          onConfirm={() => {
            setDeleting(false)
            void onDelete(staple.id)
          }}
        />
      )}
    </Modal>
  )
}
