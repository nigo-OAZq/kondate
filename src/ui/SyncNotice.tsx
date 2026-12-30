import { useEffect, useState } from 'react'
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

  if (!offline && !(unsent && slow)) return null
  return (
    <p className="banner sync" role="status">
      {!offline
        ? '変更を相手に送っています…'
        : unsent
          ? '圏外です。まだ相手に届いていない変更があります。電波が戻ったら送ります。'
          : '圏外です。変更できるのは、買い物リストと常備品だけです。'}
    </p>
  )
}
