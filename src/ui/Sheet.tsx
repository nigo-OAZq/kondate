import type { ReactNode } from 'react'
import { Modal } from './Modal'

interface Props {
  title: string
  failure: string
  onClose(): void
  children: ReactNode
}

/** 献立ページの行やカードを押した先。中身が長いときは、この中だけをスクロールする */
export function Sheet({ title, failure, onClose, children }: Props) {
  return (
    <Modal label={title} className="picker sheet" onClose={onClose}>
      <header className="picker-head">
        <h2>{title}</h2>
        <button type="button" onClick={onClose}>
          閉じる
        </button>
        {failure && (
          <p className="error" role="alert">
            {failure}
          </p>
        )}
      </header>
      {children}
    </Modal>
  )
}
