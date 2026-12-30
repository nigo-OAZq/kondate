import { expect, it } from 'vitest'
import { isLink, youtubeVideo } from './link'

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

it.each([
  'https://youtu.be/GAF_IanrgLo?si=-r-oEx5AK2Qaooxk',
  ' https://www.youtube.com/watch?v=GAF_IanrgLo&t=10s ',
  'https://m.youtube.com/watch?app=desktop&v=GAF_IanrgLo',
  'https://youtube.com/shorts/GAF_IanrgLo?feature=share',
  'https://www.youtube.com/live/GAF_IanrgLo',
])('YouTubeの動画: %s', (text) =>
  expect(youtubeVideo(text)).toBe('https://www.youtube.com/watch?v=GAF_IanrgLo'),
)

it.each([
  '',
  'https://www.instagram.com/reel/DhczvTzzXNQ/',
  'https://www.youtube.com/@channel',
  'https://www.youtube.com/playlist?list=GAF_IanrgLo',
  'https://www.youtube.com/watch?v=short',
  'https://youtu.be/',
  'https://youtube.com.example.com/watch?v=GAF_IanrgLo',
  'https://example.com/?u=https://youtu.be/GAF_IanrgLo',
])('YouTubeの動画ではない: %s', (text) => expect(youtubeVideo(text)).toBeUndefined())
