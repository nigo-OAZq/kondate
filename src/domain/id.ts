/**
 * 重複しないID（UUID v4）を作る。
 * crypto.randomUUID は https か localhost でしか使えず、
 * 家のWi-Fiからhttpで開いたiPhoneで動かないため、自前で組み立てる。
 */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}
