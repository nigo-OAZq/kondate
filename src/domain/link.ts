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
