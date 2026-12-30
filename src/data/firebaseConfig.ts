import type { FirebaseOptions } from 'firebase/app'

/**
 * Firebaseの管理画面に出る、ウェブアプリ用の設定値。
 * 公開したアプリに必ず入り、誰でも見られる値なので、秘密ではない。
 * データは firestore.rules で守る。サービスアカウントの鍵は、絶対にここへ書かない。
 */
export const firebaseConfig: FirebaseOptions | null = null
