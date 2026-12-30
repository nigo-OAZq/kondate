import { expect, it } from 'vitest'
import { isLink } from './link'

it.each([
  'https://www.instagram.com/reel/abc/?igsh=1%3D',
  'http://example.com',
  'HTTPS://youtu.be/x',
  'https://例え.jp/レシピ',
])('開ける: %s', (text) => expect(isLink(text)).toBe(true))

it.each([
  '',
  'www.instagram.com',
  'javascript:alert(1)',
  'JavaScript://example.com/%0aalert(1)',
  'data:text/html,x',
  'file:///etc/passwd',
  'https:example.com',
  'https://',
  'おいしい https://example.com',
  ' https://example.com',
  `https://example.com/${'a'.repeat(2000)}`,
  undefined,
])('断る: %s', (text) => expect(isLink(text)).toBe(false))
