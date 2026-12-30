import { useRef, useState } from 'react'
import { LogInError } from '../data/session'
import { Icon } from './Icon'

interface Props {
  expired: boolean
  onLogIn(email: string, password: string): Promise<void>
}

export function LogInView({ expired, onLogIn }: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [failure, setFailure] = useState('')
  const busy = useRef(false)

  const submit = async () => {
    if (busy.current) return
    if (!email.trim() || !password) {
      setFailure('メールアドレスとパスワードを入れてください。')
      return
    }
    busy.current = true
    setFailure('')
    try {
      await onLogIn(email.trim(), password)
    } catch (error) {
      console.error(error)
      setFailure(
        error instanceof LogInError
          ? `${error.message}。`
          : 'ログインできませんでした。もう一度試してください。',
      )
    } finally {
      busy.current = false
    }
  }

  return (
    <main>
      <form
        className="log-in"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="log-in-mark">
          <Icon name="dishes" filled />
        </div>
        <header className="bar">
          <h1>献立と買い物</h1>
        </header>
        {expired && (
          <p className="hint">
            ログインが切れました。同じアカウントで入り直すと、まだ相手に届いていない変更も送られます。
          </p>
        )}
        <label className="field">
          <span>メールアドレス</span>
          <input
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field">
          <span>パスワード</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {failure && (
          <p className="error" role="alert">
            {failure}
          </p>
        )}
        <button type="submit" className="primary">
          ログイン
        </button>
      </form>
    </main>
  )
}
