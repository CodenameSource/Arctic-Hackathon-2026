import { Fragment } from "react"

/** Just enough markdown for what agents write: headings, lists, paragraphs, **bold**, `code`. Source links are opt-in. React escapes the rest. */
export function Md({ text, linkSources = false }: { text: string; linkSources?: boolean }) {
  const bold = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((x, i) => {
    if (i % 2) return <b key={i}>{x}</b>
    if (!linkSources) return x
    const links = /\[([^\]]+)\]\((https?:\/\/[^\s<>()]+)\)|(https?:\/\/[^\s<>()]+)/gi
    let end = 0
    const content: React.ReactNode[] = []
    for (const match of x.matchAll(links)) {
      const [, label, markdownUrl, bareUrl] = match
      const url = markdownUrl ?? bareUrl
      content.push(x.slice(end, match.index),
        <a key={match.index} href={url} target="_blank" rel="noreferrer">{label ?? url}</a>)
      end = match.index + match[0].length
    }
    return [...content, x.slice(end)]
  })
  const inline = (s: string) => s.split(/`([^`]+)`/g).flatMap((x, i) => i % 2 ? [<code key={`c${i}`} className="ap-md-code">{x}</code>] : [<Fragment key={i}>{bold(x)}</Fragment>])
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
