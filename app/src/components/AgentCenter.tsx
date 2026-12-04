/* The notification center: the sidebar's Agent box opens a panel of what the agent works on (chat turns, drafting,
   submitting, research, searches), each with its live step or thought, its answer, and a link back. */
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { clearFinished, isLive, markAllRead, useActivity, type Activity } from "../activity"
import { Md } from "./Md"
import { Sq, Starburst } from "../ds"
import { feed, useLive, useSocket } from "../live"
import { useStore } from "../store"

// Orange only when the agent waits for the user; work in progress is ink.
const COLOR = { working: "#000114", waiting: "#f25410", done: "#4d4d4d", failed: "#a1a1a1" } as const
const LABEL = { working: "Working", waiting: "Needs you", done: "Done", failed: "Stopped" } as const

const tail = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim()
  return t.length > n ? `…${t.slice(t.length - n).replace(/^\S*\s/, "")}` : t
}
const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000)
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86_400 ? `${Math.floor(s / 3600)} h ago` : new Date(iso).toLocaleDateString()
}

/** A run's name from its job and tender. */
function useTitle(a: Activity) {
  const { tenders } = useStore()
  if (a.title) return a.title
  const t = tenders.find((x) => x.id === a.tender)?.title ?? "a tender"
  return a.job === "apply" ? `Drafting the application: ${t}` : a.job === "submit" ? `Submitting on the portal: ${t}`
    : a.job === "research" ? `Researching the buyer: ${t}` : a.job === "search" ? "Searching for new tenders" : a.job === "triage" ? "Checking new pages from the watch" : "Agent run"
}

/** The latest step (or thought, unless `steps`) of a live item. */
function Now({ follow, n = 160, steps = false }: { follow: string; n?: number; steps?: boolean }) {
  const items = feed(useLive(follow).events).filter((i) => i.kind === "step" || i.kind === "log" || (!steps && i.kind === "thinking"))
  const last = items[items.length - 1]
  if (!last) return null
  return <small className={last.kind === "thinking" ? "ac-now is-thinking" : "ac-now"}>{last.kind === "thinking" ? tail(last.text, n) : last.text}</small>
}

function Item({ a, onGo }: { a: Activity; onGo: () => void }) {
  const title = useTitle(a)
  const [open, setOpen] = useState(false)
  const live = isLive(a)
  const text = a.status === "failed" ? a.error ?? a.reply : a.reply
  return (
    <li className={[a.read ? "ac-item" : "ac-item is-new", a.background && "is-background"].filter(Boolean).join(" ")}>
      <div className="ac-head">
        <Sq color={COLOR[a.status]} blink={live} />
        <b>{title}</b>
        <span className="td-label" style={{ color: a.status === "waiting" ? COLOR.waiting : undefined }}>{LABEL[a.status]} · {ago(a.ended ?? a.started)}</span>
      </div>
      {live && <Now follow={a.follow} />}
      {a.status === "waiting" && <small className="ac-now">The agent waits for your answer on the page.</small>}
      {!live && text && (
        <div className={open ? "ac-reply is-open" : "ac-reply"}>
          {a.status === "failed" ? <p>{text}</p> : <Md text={text} />}
        </div>
      )}
      <div className="ac-actions">
        {!live && text && text.length > 180 && <button type="button" onClick={() => setOpen((o) => !o)}>{open ? "Less" : "More"}</button>}
        {a.href && <a href={a.href} onClick={onGo}>Open →</a>}
      </div>
    </li>
  )
}

/** The sidebar's Agent box: what the agent does now, a count of what's new, and the panel behind it. */
export function AgentCenter({ idle }: { idle: React.ReactNode }) {
  useSocket()
  const all = useActivity()
  const [open, setOpen] = useState(false)
  const panel = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null)
  // What the user asked first; the agent's own background work (buyer research, searches) only when nothing else runs.
  const live = all.filter(isLive), mine = live.filter((a) => !a.background)
  const working = mine.length ? mine : live
  const unread = all.filter((a) => !a.read && a.status !== "working").length
  const waiting = working.some((a) => a.status === "waiting")
  const latest = working[0]
  const latestTitle = latest ? <LatestTitle a={latest} /> : null

  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener("agent-center", show)
    return () => window.removeEventListener("agent-center", show)
  }, [])
  useEffect(() => {
    if (!open) return
    markAllRead()
    const away = (e: MouseEvent) => { if (!panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus() } }
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc)
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc) }
  }, [open, all.length])

  return (
    <>
      <button ref={button} type="button" className={mine.length ? "ap-side-agent ac-trigger is-working" : "ap-side-agent ac-trigger"}
        aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}>
        <span className="ac-trigger-top">
          <span className="td-label">Agent</span>
          {unread > 0 && <span className="ap-count" aria-label={`${unread} new`}>{unread}</span>}
        </span>
        {latest ? (
          <>
            <span className="inline-flex items-center gap-2">
              <Sq color={waiting ? COLOR.waiting : mine.length ? "#000114" : "#a1a1a1"} blink />
              {waiting ? "Needs you" : working.length > 1 ? `Working on ${working.length} things` : latestTitle}
            </span>
            {!waiting && <Now follow={latest.follow} steps />}
          </>
        ) : idle}
      </button>
      {open && createPortal(
        <div ref={panel} className="ac-panel td" role="dialog" aria-label="Agent activity">
          <div className="ac-bar">
            <span className="td-win-title">agent · activity</span>
            {all.some((a) => a.status === "done" || a.status === "failed") && <button type="button" onClick={clearFinished}>Clear finished</button>}
          </div>
          {all.length ? (
            <ol className="ac-list">{all.map((a) => <Item key={a.id} a={a} onGo={() => setOpen(false)} />)}</ol>
          ) : (
            <div className="ac-empty"><Starburst /><p>When you ask the agent something or it works on a tender, you can follow it here.</p></div>
          )}
        </div>,
        document.body,
      )}
    </>
  )
}

function LatestTitle({ a }: { a: Activity }) {
  const t = useTitle(a)
  return <span className="ac-clip">{t}</span>
}
