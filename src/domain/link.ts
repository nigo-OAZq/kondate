const MAX_LINK = 2000

/**
 * 元のレシピのリンクにできるか。javascript: などを開かせないように、http と https だけを通す。
 * 保存するときだけでなく、画面に出す直前にも調べる
 */
export function isLink(text: unknown): text is string {
  if (typeof text !== 'string' || text.length > MAX_LINK || /\s/.test(text)) return false
  // 「https:example.com」のような、打ち間違いも断る
  if (!/^https?:\/\//i.test(text)) return false
  try {
    return ['http:', 'https:'].includes(new URL(text).protocol)
  } catch {
    return false
  }
}

/** YouTubeの動画のリンクなら、Geminiに渡せる形にそろえる。共有の印などの余分な物は除く。違えば undefined */
export function youtubeVideo(text: string): string | undefined {
  const link = text.trim()
  if (!isLink(link)) return undefined
  const { hostname, pathname, searchParams } = new URL(link)
  const host = hostname.replace(/^(www|m|music)\./, '')
  const [, first, second] = pathname.split('/')
  let id: string | null | undefined
  if (host === 'youtu.be') id = first
  else if (host !== 'youtube.com') return undefined
  else if (first === 'watch') id = searchParams.get('v')
  else if (first === 'shorts' || first === 'live') id = second
  return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : undefined
}
