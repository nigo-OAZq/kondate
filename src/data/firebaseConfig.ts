import type { FirebaseOptions } from 'firebase/app'

/**
 * Firebaseの管理画面に出る、ウェブアプリ用の設定値。
 * 公開したアプリに必ず入り、誰でも見られる値なので、秘密ではない。
 * データは firestore.rules で守る。サービスアカウントの鍵は、絶対にここへ書かない。
 */
export const firebaseConfig: FirebaseOptions = {
  apiKey: 'AIzaSyDRcC_f5a_F8DEb3rF3dDq0JtnYLZ4M7XY',
  authDomain: 'fire-nigo-oazq.firebaseapp.com',
  projectId: 'fire-nigo-oazq',
  storageBucket: 'fire-nigo-oazq.firebasestorage.app',
  messagingSenderId: '381589832734',
  appId: '1:381589832734:web:4da92d8b6efea0a7119a0f',
}

/**
 * スクショの読み取りを、公開しているこのアプリからだけ使えるようにする、App Check用のサイトキー。
 * これも公開される値で、秘密ではない。対になる秘密の鍵は、ここへ書かない。
 */
export const recaptchaSiteKey = '6LduZVQuAAAAAFepTA3HmSWnIU5Eg08GqwogySsG'
