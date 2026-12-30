import { useCallback, useEffect, useRef, useState } from 'react'
import type { Repository } from '../data/repository'
import { isDenied, type Session } from '../data/session'
import { App } from './App'
import { LogInView } from './LogInView'

type State =
  | { name: 'checking' }
  /** expired は、自分でログアウトしていないのに、ログインが無効になったとき */
  | { name: 'loggedOut'; expired: boolean }
  | { name: 'loggedIn'; repository: Promise<Repository> }
  /** ログインはできたが、許可した2人ではない */
  | { name: 'denied' }

/** ログインしている人にだけ、アプリの中身を見せる */
export function Root({ session }: { session: Session }) {
  const [state, setState] = useState<State>({ name: 'checking' })
  const loggedIn = useRef(false)

  useEffect(
    () =>
      session.watch((uid) => {
        if (uid) {
          if (loggedIn.current) return
          loggedIn.current = true
          const deny = () => setState({ name: 'denied' })
          const repository = session.open(uid, deny)
          repository.catch((error: unknown) => {
            if (isDenied(error)) deny()
          })
          setState({ name: 'loggedIn', repository })
        } else if (loggedIn.current) {
          // 控えは使用中だと消せないので、開き直してから消す。ほかのタブでログアウトしたときも同じ
          location.reload()
        } else if (session.lastUser()) {
          // まだ届いていない変更が残っているかもしれないので、控えを消さない
          setState({ name: 'loggedOut', expired: true })
        } else {
          session
            .clearCopy()
            .catch(console.error) // ほかのタブが使用中。次に開いたときに、また消す
            .then(() => setState({ name: 'loggedOut', expired: false }))
        }
      }),
    [session],
  )

  const logOut = useCallback(() => session.logOut(), [session])

  if (state.name === 'checking') return <main aria-busy="true" />
  if (state.name === 'loggedOut') return <LogInView expired={state.expired} onLogIn={session.logIn} />
  if (state.name === 'denied') {
    return (
      <main>
        <p className="error" role="alert">
          このアカウントは、共有データを使う許可がありません。
        </p>
        <button type="button" onClick={() => void logOut().catch(console.error)}>
          ログアウトする
        </button>
      </main>
    )
  }
  return <App repository={state.repository} onLogOut={logOut} onRead={session.readRecipe} />
}
