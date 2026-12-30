import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app'
import {
  connectFirestoreEmulator,
  doc,
  initializeFirestore,
  memoryLocalCache,
  memoryLruGarbageCollector,
  setDoc,
  type Firestore,
} from 'firebase/firestore'
import type { LastWeek } from './lastWeek'
import { openRepository, type Repository } from './repository'

const HOST = '127.0.0.1'
const PORT = 8080

export const HUSBAND = 'husband'
export const WIFE = 'wife'

/** 本番と同じセキュリティルールで動く、テストごとに空の保存先 */
export async function createCloud() {
  const projectId = `demo-${crypto.randomUUID()}`
  const env: RulesTestEnvironment = await initializeTestEnvironment({
    projectId,
    firestore: { host: HOST, port: PORT, rules: readFileSync('firestore.rules', 'utf8') },
  })
  await env.withSecurityRulesDisabled(async (admin) => {
    const db = admin.firestore() as unknown as Firestore
    for (const uid of [HUSBAND, WIFE]) await setDoc(doc(db, 'members', uid), {})
  })
  const apps: FirebaseApp[] = []

  /** その人の端末。uid がなければ、ログインしていない人 */
  function connect(uid?: string): Firestore {
    const app = initializeApp({ projectId, apiKey: 'fake' }, crypto.randomUUID())
    apps.push(app)
    const db = initializeFirestore(app, {
      localCache: memoryLocalCache({ garbageCollector: memoryLruGarbageCollector() }),
    })
    connectFirestoreEmulator(db, HOST, PORT, uid ? { mockUserToken: { sub: uid } } : undefined)
    return db
  }

  return {
    connect,
    async open(getToday: () => string, uid = HUSBAND, lastWeek = memoryLastWeek()): Promise<Repository> {
      return openRepository(connect(uid), { getToday, lastWeek })
    },
    async close() {
      await Promise.all(apps.map((app) => deleteApp(app)))
      await env.cleanup()
    },
  }
}

export type Cloud = Awaited<ReturnType<typeof createCloud>>

export function memoryLastWeek(): LastWeek {
  let value: ReturnType<LastWeek['get']>
  return {
    get: () => value,
    set: (next) => {
      value = next
    },
  }
}
