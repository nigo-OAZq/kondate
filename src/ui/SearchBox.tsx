import { useRef, type KeyboardEvent } from 'react'

interface Props {
  label: string
  value: string
  onChange(value: string): void
}

/** 日本語の変換を決めるEnterか。Safariでは isComposing が先に終わるので、keyCode も見る */
export const isConverting = (e: KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229

/** 一覧を絞る検索欄 */
export function SearchBox({ label, value, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="search" role="search">
      <input
        ref={input}
        value={value}
        maxLength={50}
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        aria-label={label}
        placeholder={label}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // もう絞れているので、キーボードを閉じて一覧を見せる。変換を決めるEnterでは閉じない
          if (e.key === 'Enter' && !isConverting(e)) e.currentTarget.blur()
        }}
      />
      {value !== '' && (
        <button
          type="button"
          aria-label="検索の文字を消す"
          onClick={() => {
            onChange('')
            input.current?.focus()
          }}
        >
          ×
        </button>
      )}
    </div>
  )
}

export const NotFound = ({ query }: { query: string }) => (
  <p className="empty" role="status">
    「{query.trim()}」は見つかりませんでした
  </p>
)
