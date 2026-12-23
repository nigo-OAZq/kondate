// 圏外でも開けるように、アプリのファイルを端末に残す。
// __VERSION__ と __FILES__ は、ビルドのときに vite.config.ts が埋める。
//
// 新しい版は裏で用意し、開いている画面を全部閉じて、次に開いたときに切り替わる。
// 使っている途中で新旧のファイルが混ざらないよう、skipWaiting は使わない。

// 保存場所は同じドメインのほかのページと共用なので、自分の分だけを名前で見分ける
const PREFIX = 'kondate-'
const CACHE = PREFIX + '__VERSION__'
const FILES = __FILES__

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key)),
        ),
      ),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.match(request.mode === 'navigate' ? 'index.html' : request, { ignoreVary: true }),
      )
      .then((cached) => cached ?? fetch(request)),
  )
})
