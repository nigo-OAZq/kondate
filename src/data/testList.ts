import { buildRows, formatLine, sourcesOf, type Period } from '../domain/shopping'
import type { Repository } from './repository'

/** 画面に出る買い物リストを、保存先の内容から作る */
export async function readList(repo: Repository, today: string, period?: Period) {
  const data = await repo.load()
  const sources = sourcesOf(data.weeks, today, period)
  const { listed, home } = buildRows(sources, data, data.shopping, data.staples)
  const text = (rows: typeof listed) =>
    rows.map((r) => `${r.name} ${formatLine(r)}${r.checked ? '✓' : ''}`)
  return { data, listed, home, list: text(listed), homeList: text(home) }
}
