import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  setDoc,
} from 'firebase/firestore'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createCloud, HUSBAND, memoryLastWeek, WIFE, type Cloud } from './testCloud'
import { openRepository } from './repository'

const PATHS = ['shared/catalog', 'weeks/w', 'shopping/w']
const denied = { code: 'permission-denied' }
let cloud: Cloud

beforeAll(async () => {
  cloud = await createCloud()
  const db = cloud.connect(HUSBAND)
  for (const path of PATHS) await setDoc(doc(db, path), { by: HUSBAND })
})
afterAll(() => cloud.close())

describe.each([
  ['ログインしていない人', undefined],
  ['許可していないアカウント', 'stranger'],
])('%s', (_name, uid) => {
  it.each([...PATHS, 'members/husband', 'members/stranger', 'other/x'])(
    '%s を読めず、書けず、消せない',
    async (path) => {
      const ref = doc(cloud.connect(uid), path)
      await expect(getDoc(ref)).rejects.toMatchObject(denied)
      await expect(setDoc(ref, { x: 1 })).rejects.toMatchObject(denied)
      await expect(deleteDoc(ref)).rejects.toMatchObject(denied)
    },
  )
  it.each(['shared', 'weeks', 'shopping', 'members'])('%s の一覧を取れない', async (path) => {
    await expect(getDocs(collection(cloud.connect(uid), path))).rejects.toMatchObject(denied)
  })
  it('アプリから開いても断られる', async () => {
    await expect(
      openRepository(cloud.connect(uid), { lastWeek: memoryLastWeek() }),
    ).rejects.toMatchObject(denied)
  })
})

describe('許可した2人', () => {
  it('相手が書いた物を読み書きできる', async () => {
    const db = cloud.connect(WIFE)
    for (const path of PATHS) {
      expect((await getDoc(doc(db, path))).data()).toEqual({ by: HUSBAND })
      await setDoc(doc(db, path), { by: HUSBAND })
    }
    expect((await getDocsFromServer(collection(db, 'weeks'))).size).toBe(1)
  })
  it('許可する人の一覧は、読むことも変えることもできない', async () => {
    const db = cloud.connect(HUSBAND)
    await expect(getDoc(doc(db, 'members', HUSBAND))).rejects.toMatchObject(denied)
    await expect(setDoc(doc(db, 'members', 'stranger'), {})).rejects.toMatchObject(denied)
    await expect(deleteDoc(doc(db, 'members', WIFE))).rejects.toMatchObject(denied)
  })
})
