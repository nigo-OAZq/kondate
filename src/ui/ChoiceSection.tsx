import { useId, useState } from 'react'
import {
  choiceWarning,
  groupSlots,
  joinNames,
  picksOf,
  type ChoicePick,
  type Slot,
  type SlotGroup,
} from '../domain/choices'
import type { Names } from '../domain/sameNames'
import type { Remnant, Shopping } from '../domain/types'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'

interface Props {
  slots: Slot[]
  shopping: Shopping
  names: Names
  /** 使いかけ。ある候補に印を付ける */
  remnants: Remnant[]
  onChoose(picks: ChoicePick[]): void
}

/** 「どちらでもいい」材料の、どれを使うかを選ぶ所。候補の顔ぶれが同じ材料は、まとめて選ぶ */
export function ChoiceSection({ slots, shopping, names, remnants, onChoose }: Props) {
  const [asking, setAsking] = useState<{ message: string; picks: ChoicePick[] }>()
  const left = new Set(remnants.map((r) => names.keyOf(r.name)))
  const choose = (group: SlotGroup, key: string | null) => {
    const picks = picksOf(group, key)
    const message = choiceWarning(picks, shopping, names.keyOf)
    if (message) setAsking({ message, picks })
    else onChoose(picks)
  }
  return (
    <>
      {groupSlots(slots).map((group) => (
        <ChoiceRow key={group.key} group={group} left={left} onChoose={(key) => choose(group, key)} />
      ))}
      {asking && (
        <ConfirmDialog
          message={asking.message}
          confirmLabel="変える"
          onClose={() => setAsking(undefined)}
          onConfirm={() => {
            setAsking(undefined)
            onChoose(asking.picks)
          }}
        />
      )}
    </>
  )
}

function ChoiceRow({
  group,
  left,
  onChoose,
}: {
  group: SlotGroup
  /** 使いかけがある材料の key */
  left: Set<string>
  onChoose(key: string | null): void
}) {
  const id = useId()
  const label = joinNames(group.options.map((o) => o.name))
  const option = (key: string | null, name: string, mark?: string) => (
    <label key={key}>
      <input type="radio" name={id} checked={group.chosen === key} onChange={() => onChoose(key)} />
      <span>
        {name}
        {mark && <small>{mark}</small>}
      </span>
    </label>
  )
  return (
    <div className="choice">
      <div className="choices" role="radiogroup" aria-label={`${label}のどれにするか`}>
        {option(null, 'まだ決めない')}
        {group.options.map((o) =>
          option(o.key, o.name, o.stocked ? '家にある' : left.has(o.key) ? '使いかけあり' : undefined),
        )}
      </div>
      {group.chosen === undefined && <p className="hint">献立によって、選んだ物が違います。</p>}
    </div>
  )
}

/** 買い物リストの「選ぶ」「選び直す」を押した先 */
export function ChoiceDialog({ onClose, onChoose, ...props }: Props & { onClose(): void }) {
  return (
    <Modal label="どれにするか選ぶ" onClose={onClose}>
      <h2 className="dialog-title">どれにしますか？</h2>
      <ChoiceSection {...props} onChoose={onChoose} />
      <div className="dialog-actions">
        <button type="button" onClick={onClose}>
          閉じる
        </button>
      </div>
    </Modal>
  )
}
