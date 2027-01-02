/** 「家に使いかけあり（半分）」の印。1つずつ行を分けて出す */
export function RemnantMarks({ marks }: { marks: string[] }) {
  return marks.map((mark) => (
    <span key={mark} className="remnant-mark">
      {mark}
    </span>
  ))
}
