import { useEffect, useRef, useState } from 'react'
import type { Status } from '../data/repository'

/** すぐ届くときに、一瞬だけ出て消えるのを防ぐ */
const DELAY = 2_000

/** 圏外のときと、まだ相手に届いていない変更があるときに出す */
export function SyncNotice({ offline, unsent }: Status) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setSlow(false)
    if (!unsent) return
    const timer = setTimeout(() => setSlow(true), DELAY)
    return () => clearTimeout(timer)
  }, [unsent])

  const shown = offline || (unsent && slow)
  const notice = useRef<HTMLParagraphElement>(null)
  // 上に残る物が知らせの下に隠れないように、高さを画面全体に伝える
  useEffect(() => {
    if (!shown || !notice.current) return
    const root = document.documentElement
    const observer = new ResizeObserver(([entry]) => {
      root.style.setProperty('--notice', `${entry!.target.getBoundingClientRect().height}px`)
    })
    observer.observe(notice.current, { box: 'border-box' })
    return () => {
      observer.disconnect()
      root.style.removeProperty('--notice')
    }
  }, [shown])

  if (!shown) return null
  return (
    <p ref={notice} className="banner sync" role="status">
      {!offline
        ? '変更を相手に送っています…'
        : unsent
          ? '圏外です。まだ相手に届いていない変更があります。電波が戻ったら送ります。'
          : '圏外です。変更できるのは、買い物リストと常備品だけです。'}
    </p>
  )
}
