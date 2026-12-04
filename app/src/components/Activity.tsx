/* The agent at work, live (live.ts): its last steps and, under them, what it is thinking right now. */
import { feed, useLive } from "../live"

const tail = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim()
  return t.length > n ? `…${t.slice(t.length - n).replace(/^\S*\s/, "")}` : t
}

/** The steps of a run or chat turn (`run:<id>`, `turn:<id>`), newest last, and its current thinking. Nothing until the first event. */
export function Activity({ follow, steps = 8, live = true }: { follow: string | undefined; steps?: number; live?: boolean }) {
  const { events } = useLive(follow)
  const items = feed(events)
  const lines = items.filter((i) => i.kind === "step" || i.kind === "log")
  const last = items[items.length - 1]
  const thinking = live && last?.kind === "thinking" ? last.text : ""
  if (!lines.length && !thinking) return null
  const shown = lines.slice(-steps), skipped = lines.length - shown.length
  return (
    <div className="ap-activity" aria-live="polite">
      <ol className="ap-log ap-run-log" aria-label="What the agent is doing">
        {shown.map((l, i) => {
          const now = live && !thinking && i === shown.length - 1
          return (
            <li key={skipped + i} className={now ? "is-live" : undefined}>
              <time>{String(skipped + i + 1).padStart(2, "0")}</time>
              <span>{l.text}{now && <i className="ap-caret" />}</span>
            </li>
          )
        })}
      </ol>
      {thinking && <p className="ap-thinking"><span className="td-label">Thinking</span>{tail(thinking, 320)}<i className="ap-caret" /></p>}
    </div>
  )
}
