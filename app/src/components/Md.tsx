/** Just enough markdown for what agents write: headings, - and 1. lists, paragraphs, **bold**. React escapes the rest. */
export function Md({ text }: { text: string }) {
  const inline = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((x, i) => i % 2 ? <b key={i}>{x}</b> : x)
  const blocks: React.ReactNode[] = []
  let items: string[] = [], ordered = false
  const flush = () => {
    if (items.length) blocks.push(ordered
      ? <ol key={blocks.length} className="ap-md-ol">{items.map((x, i) => <li key={i}>{inline(x)}</li>)}</ol>
      : <ul key={blocks.length} className="td-bullets">{items.map((x, i) => <li key={i}>{inline(x)}</li>)}</ul>)
    items = []
  }
  for (const line of text.split("\n")) {
    const l = line.trim()
    const item = l.match(/^(?:([-*])|\d+[.)]) (.*)$/)
    if (item) {
      if (items.length && ordered === !item[1]) { items.push(item[2]); continue }
      flush(); ordered = !item[1]; items.push(item[2]); continue
    }
    flush()
    if (!l) continue
    blocks.push(/^#{1,6} /.test(l) ? <b key={blocks.length} className="ap-md-h">{inline(l.replace(/^#+ /, ""))}</b> : <p key={blocks.length}>{inline(l)}</p>)
  }
  flush()
  return <div className="ap-md">{blocks}</div>
}
