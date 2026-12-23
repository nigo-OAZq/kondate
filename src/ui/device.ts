/** iPhone・iPadのSafariなどで、ホーム画面からではなくブラウザで開いているか */
export function isIosBrowser(): boolean {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  const standalone =
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true
  return ios && !standalone
}

let offline: Promise<void> | null = null

/** 圏外でも開けるように、必要なファイルを端末に残す。httpsかlocalhostでだけ使える */
export function setUpOffline(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  offline = prepareOffline()
  offline.catch(console.error)
  // 空き容量が減ったときに、データを勝手に消されにくくする
  void navigator.storage?.persist?.().catch(console.error)
}

/** serviceWorker.ready は失敗しても待ち続けるので、最初の準備の失敗は自分で見つける */
async function prepareOffline(): Promise<void> {
  const registration = await navigator.serviceWorker.register('./sw.js')
  // 前に準備した版があれば、新しい版の用意に失敗しても圏外で開ける
  if (registration.active) return
  const worker = registration.installing ?? registration.waiting
  await new Promise<void>((resolve, reject) => {
    const check = () => {
      if (registration.active) resolve()
      else if (!worker || worker.state === 'redundant') {
        reject(new Error('圏外で使う準備に失敗しました'))
      }
    }
    worker?.addEventListener('statechange', check)
    check()
  })
}

/** 圏外で使う準備が終わったら解決し、失敗したら reject する。使えない開き方なら null */
export function offlineReady(): Promise<void> | null {
  return offline
}

/**
 * ファイルを渡す。スマホでは共有メニューを開き、それ以外ではダウンロードする。
 * 共有メニューはボタンを押した直後しか開けないので、ファイルは先に作っておくこと。
 */
export async function handOver(file: File): Promise<'shared' | 'downloaded' | 'canceled'> {
  const touch = matchMedia('(pointer: coarse)').matches
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'canceled'
      throw error
    }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  // すぐに消すと、保存が始まる前に無効になることがある
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return 'downloaded'
}
