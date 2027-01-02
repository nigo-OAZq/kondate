import { useEffect, useRef, useState } from 'react'
import { PlanError, type Data, type Repository } from '../data/repository'
import { BackupError, parseBackup, toBackupText, type Backup } from '../domain/backup'
import { localToday } from '../domain/week'
import { ConfirmDialog } from './ConfirmDialog'
import { SameSection } from './SameSection'
import { WeightSection } from './WeightSection'
import { handOver, offlineReady } from './device'

interface Props {
  data: Data
  repository: Repository
  onChanged(): Promise<void>
  /** 全データを置き換えた後に呼ぶ */
  onReplaced(): Promise<void>
  onLogOut(): Promise<void>
}

const describe = (data: { dishes: unknown[]; weeks: unknown[]; staples?: unknown[]; remnants?: unknown[] }) =>
  `料理${data.dishes.length}品、献立${data.weeks.length}週分` +
  (data.staples ? `、常備品${data.staples.length}個` : '') +
  (data.remnants ? `、使いかけ${data.remnants.length}個` : '')

export function SettingsView({ data, repository, onChanged, onReplaced, onLogOut }: Props) {
  const [file, setFile] = useState<File>()
  const [leaving, setLeaving] = useState<{ unsent: boolean }>()
  const [incoming, setIncoming] = useState<Backup>()
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()
  const [offline, setOffline] = useState<'preparing' | 'ready' | 'failed' | 'unavailable'>(
    'preparing',
  )
  const input = useRef<HTMLInputElement>(null)

  // 共有メニューは押した直後しか開けないので、書き出すファイルは先に作っておく
  useEffect(() => {
    let current = true
    repository
      .exportAll()
      .then((all) => {
        if (!current) return
        setFile(
          new File([toBackupText(all)], `kondate-${localToday()}.json`, {
            type: 'application/json',
          }),
        )
      })
      .catch((error: unknown) => {
        console.error(error)
        if (current) setMessage({ text: '書き出すデータを用意できませんでした。', error: true })
      })
    return () => {
      current = false
    }
  }, [repository, data])

  useEffect(() => {
    const ready = offlineReady()
    if (ready) {
      ready.then(
        () => setOffline('ready'),
        () => setOffline('failed'),
      )
    } else setOffline('unavailable')
  }, [])

  const exportFile = async () => {
    if (!file) return
    setMessage(undefined)
    try {
      const result = await handOver(file)
      if (result !== 'canceled') setMessage({ text: `${file.name} を書き出しました。` })
    } catch (error) {
      console.error(error)
      setMessage({ text: '書き出せませんでした。もう一度試してください。', error: true })
    }
  }

  const readFile = async (chosen: File) => {
    setMessage(undefined)
    try {
      setIncoming(parseBackup(await chosen.text()))
    } catch (error) {
      console.error(error)
      setMessage({
        text:
          error instanceof BackupError
            ? `${error.message}。今のデータは変わっていません。`
            : 'ファイルを読めませんでした。今のデータは変わっていません。',
        error: true,
      })
    }
  }

  const replace = async (backup: Backup) => {
    setIncoming(undefined)
    try {
      await repository.replaceAll(backup.data)
    } catch (error) {
      console.error(error)
      setMessage({
        text:
          error instanceof PlanError
            ? `${error.message}。`
            : '読み込めませんでした。今のデータは変わっていません。',
        error: true,
      })
      return
    }
    try {
      await onReplaced()
      setMessage({ text: `読み込みました（${describe(backup.data)}）。` })
    } catch (error) {
      console.error(error)
      setMessage({ text: '読み込みました。アプリを開き直してください。', error: true })
    }
  }

  return (
    <main>
      <header className="bar">
        <h1>設定</h1>
      </header>

      {message && (
        <p className={message.error ? 'error' : 'done'} role={message.error ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}

      <SameSection data={data} repository={repository} onChanged={onChanged} />
      <WeightSection data={data} repository={repository} onChanged={onChanged} />

      <section className="setting">
        <h2>バックアップ</h2>
        <p className="hint">
          データは2人で共有しています。間違えて消したときに戻せるように、ときどき書き出してください。ファイルから読み込むと、2人分のデータが置き換わります。
        </p>
        <button type="button" disabled={!file} onClick={() => void exportFile()}>
          ファイルに書き出す
        </button>
        <button type="button" onClick={() => input.current?.click()}>
          ファイルから読み込む
        </button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="読み込むファイル"
          onChange={(e) => {
            const chosen = e.target.files?.[0]
            // 同じファイルをもう一度選んでも動くようにする
            e.target.value = ''
            if (chosen) void readFile(chosen)
          }}
        />
      </section>

      <section className="setting">
        <h2>圏外で使う</h2>
        <p className="hint">
          {offline === 'ready' && '準備ができています。圏外でも開けます。'}
          {offline === 'preparing' && '準備しています。終わるまで、電波のある所で開いておいてください。'}
          {offline === 'failed' && '準備に失敗しました。電波のある所で、アプリを開き直してください。'}
          {offline === 'unavailable' && 'この開き方では、圏外では使えません。公開したページから開いてください。'}
        </p>
      </section>

      <section className="setting">
        <h2>iPhoneのホーム画面に追加する</h2>
        <ol>
          <li>Safariでこのページを開き、共有ボタンを押す</li>
          <li>「ホーム画面に追加」を選ぶ</li>
          <li>電波のある所で、ホーム画面のアイコンから一度開く</li>
        </ol>
        <p className="hint">
          Safariで開いた画面とホーム画面のアプリは、別々に動きます。いつもホーム画面から開いてください。ログインは、ホーム画面から開いたアプリでもう一度必要です。
        </p>
      </section>

      <section className="setting">
        <h2>ログアウト</h2>
        <p className="hint">この端末に残した控えを消します。共有データは消えません。</p>
        <button type="button" onClick={() => setLeaving({ unsent: repository.status().unsent })}>
          ログアウトする
        </button>
      </section>

      {leaving && (
        <ConfirmDialog
          message={
            leaving.unsent
              ? 'まだ相手に届いていない変更があります。今ログアウトすると、その変更は消えます。ログアウトしますか？'
              : 'ログアウトしますか？ 次に使うときは、メールアドレスとパスワードが必要です。'
          }
          confirmLabel="ログアウトする"
          onClose={() => setLeaving(undefined)}
          onConfirm={() => {
            setLeaving(undefined)
            onLogOut().catch((error: unknown) => {
              console.error(error)
              setMessage({ text: 'ログアウトできませんでした。もう一度試してください。', error: true })
            })
          }}
        />
      )}

      {incoming && (
        <ConfirmDialog
          message={`2人で共有しているデータ（${describe(data)}）を消して、${new Date(incoming.exportedAt).toLocaleString('ja-JP')}に書き出したデータ（${describe(incoming.data)}）に置き換えますか？ 相手の画面も置き換わります。${incoming.data.staples ? '' : 'このファイルには常備品がないので、今の常備品はそのまま残ります。'}${incoming.data.weights ? '' : 'このファイルには材料の目安がないので、今の目安はそのまま残ります。'}${incoming.data.same ? '' : 'このファイルには「同じ物」がないので、今の組はそのまま残ります。'}${incoming.data.remnants ? '' : 'このファイルには使いかけがないので、今の使いかけはそのまま残ります。'}元には戻せません。`}
          confirmLabel="置き換える"
          onClose={() => setIncoming(undefined)}
          onConfirm={() => void replace(incoming)}
        />
      )}
    </main>
  )
}
