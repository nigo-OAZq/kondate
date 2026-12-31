import { useRef, useState } from 'react'
import { PlanError } from '../data/repository'
import type { Question } from '../domain/sameNames'
import { Modal } from './Modal'

interface Props {
  question: Question
  onAnswer(isSame: boolean): Promise<void>
  onLater(): void
}

/** 「同じ？」と聞く。答えるまで、何もまとめない */
export function QuestionDialog({ question: { names }, onAnswer, onLater }: Props) {
  const [failure, setFailure] = useState('')
  const busy = useRef(false)
  const choose = async (isSame: boolean) => {
    if (busy.current) return
    busy.current = true
    setFailure('')
    try {
      await onAnswer(isSame)
    } catch (error) {
      console.error(error)
      setFailure(
        error instanceof PlanError ? error.message : '保存できませんでした。もう一度試してください。',
      )
    }
    busy.current = false
  }
  const title = `「${names[0]}」と「${names[1]}」は同じ物？`
  return (
    <Modal label={title} onClose={onLater}>
      <h2 className="dialog-title">{title}</h2>
      <p className="hint">
        同じ物にすると、買い物リストで合算し、常備品とも合わせます。料理に書いた名前は変わりません。
      </p>
      {failure && (
        <p className="error" role="alert">
          {failure}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="later" onClick={onLater}>
          後で
        </button>
        <button type="button" onClick={() => void choose(false)}>
          別の物
        </button>
        <button type="button" className="primary" onClick={() => void choose(true)}>
          同じ物
        </button>
      </div>
    </Modal>
  )
}
