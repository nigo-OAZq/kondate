import { FirebaseError, initializeApp } from 'firebase/app'
import {
  browserLocalPersistence,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth'
import {
  clearIndexedDbPersistence,
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore'
import type { ReadRecipe, RecipeSource } from '../domain/recipe'
import { firebaseConfig, recaptchaSiteKey } from './firebaseConfig'
import { localLastWeek } from './lastWeek'
import { localPeriod } from './shoppingPeriod'
import { openRepository, type Repository } from './repository'

/** そのまま画面に出せる理由を持つエラー */
export class LogInError extends Error {}

export interface Session {
  /**
   * ログインの状態が変わるたびに呼ばれる。uid が undefined なら、ログインしていない。
   * lastUser() が残っていれば、自分でログアウトしたのではなく、ログインが無効になっている。
   */
  watch(listener: (uid: string | undefined) => void): () => void
  logIn(email: string, password: string): Promise<void>
  logOut(): Promise<void>
  /** 端末に控えを残している人。自分でログアウトすると undefined になる */
  lastUser(): string | undefined
  /** 端末に残した共有データの控えを消す。ログインしていないときに、開く前にだけ使える */
  clearCopy(): Promise<void>
  open(uid: string, onLost: () => void): Promise<Repository>
  /** スクショからレシピを読み取る。できない理由は ReadError で伝える */
  readRecipe(source: RecipeSource): Promise<ReadRecipe>
}

const LAST_USER = 'kondate-user'
/** 起動のとき、ログインの再確認を待つ長さ */
const STARTUP_WAIT = 4_000

const REASONS: Record<string, string> = {
  'auth/invalid-credential': 'メールアドレスかパスワードが違います',
  'auth/invalid-email': 'メールアドレスの形が正しくありません',
  'auth/user-not-found': 'メールアドレスかパスワードが違います',
  'auth/wrong-password': 'メールアドレスかパスワードが違います',
  'auth/user-disabled': 'このアカウントは使えません',
  'auth/too-many-requests': '何度も失敗したため、一時的に止まっています。しばらく待ってください',
  'auth/network-request-failed': '電波のある所で、もう一度試してください',
}

export const isDenied = (error: unknown) =>
  error instanceof FirebaseError && error.code === 'permission-denied'

/**
 * Firebaseは起動のとき、ログインがまだ有効かをサーバーに聞き、返事を30秒待つ。
 * 電波が弱い店内で開けなくなるので、起動のときだけ早めに諦めさせる。
 * 諦めてもログインしたままになり、端末の控えで開ける。
 */
function hurryStartup(ready: () => Promise<void>) {
  const original = window.fetch
  const deadline = AbortSignal.timeout(STARTUP_WAIT)
  const hurried: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    return /identitytoolkit|securetoken/.test(url)
      ? original(input, { ...init, signal: deadline })
      : original(input, init)
  }
  window.fetch = hurried
  void ready().finally(() => {
    if (window.fetch === hurried) window.fetch = original
  })
}

export function startSession(): Session {
  // エミュレーターは、--mode emulator を付けて動かしたときだけ使う。公開用のビルドには入らない
  const emulator = import.meta.env.MODE === 'emulator'
  const config = emulator ? { projectId: 'demo-kondate', apiKey: 'fake', appId: 'fake' } : firebaseConfig

  const app = initializeApp(config)
  // getAuth は、使わないポップアップ用の部品を起動のたびに読み込んで待つので、使わない
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  })
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  })
  if (emulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    connectFirestoreEmulator(db, '127.0.0.1', 8080)
  }
  hurryStartup(() => auth.authStateReady())

  return {
    watch: (listener) => onAuthStateChanged(auth, (user) => listener(user?.uid)),
    async logIn(email, password) {
      try {
        await signInWithEmailAndPassword(auth, email, password)
      } catch (error) {
        const reason = error instanceof FirebaseError && REASONS[error.code]
        if (reason) throw new LogInError(reason)
        throw error
      }
    },
    async logOut() {
      // ほかのタブも自分でのログアウトだと分かるように、先に消す
      const user = localStorage.getItem(LAST_USER)
      localStorage.removeItem(LAST_USER)
      try {
        await signOut(auth)
      } catch (error) {
        if (user) localStorage.setItem(LAST_USER, user)
        throw error
      }
    },
    lastUser: () => localStorage.getItem(LAST_USER) ?? undefined,
    async clearCopy() {
      localLastWeek.set(undefined)
      localPeriod.set(undefined)
      await clearIndexedDbPersistence(db)
      localStorage.removeItem(LAST_USER)
    },
    async open(uid, onLost) {
      const last = localStorage.getItem(LAST_USER)
      // 前の人の控えを、別の人に見せない
      if (last && last !== uid) {
        localLastWeek.set(undefined)
        localPeriod.set(undefined)
        await clearIndexedDbPersistence(db)
      }
      localStorage.setItem(LAST_USER, uid)
      return openRepository(db, { onLost })
    },
    async readRecipe(source) {
      // 普段は使わない大きな部品なので、使うときに読み込む
      const { readRecipe } = await import('./recipeReader')
      return readRecipe(app, emulator ? undefined : recaptchaSiteKey, source)
    },
  }
}
