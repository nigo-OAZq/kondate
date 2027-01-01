// 材料名が「__」で始まると保存先の項目名に使えないので、前に文字を付ける
export const itemKey = (name: string, unit: string | null) => `c${JSON.stringify([name, unit])}`
export const nameOf = (key: string): string => JSON.parse(key.slice(1))[0]
export const homeKey = (name: string) => `h${name}`
