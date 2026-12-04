/* The notification center's list: what the agent works on for this user, newest first. Chat turns started here
   (ask.tsx) and the org's runs, learned from the live socket (live.ts) and checked against the API, so an entry
   never stays "working" for a run the agent lost. Kept in localStorage per login: a reload or a new tab keeps it. */
import { useSyncExternalStore } from "react"
import { toast } from "sonner"
import { api, ApiError, loginEmail } from "./api"
import { eventsOf, onReady, watchStatus, type LiveEvent } from "./live"

export type ActivityStatus = "working" | "waiting" | "done" | "failed"
export type Activity = {
  id: string; follow: string // "turn:<id>" or "run:<id>", for its live events
  kind: "turn" | "run"; job?: string; tender?: string
  title?: string // a chat turn's label; a run is named from its job and tender when shown
  href?: string; status: ActivityStatus; started: string; ended?: string
  reply?: string; error?: string; read: boolean
  ref?: string // what it is about, e.g. "req:<tender>:<requirement>", so that page can show the outcome in place
  files?: string[] // the files the agent wrote, from its live events
  background?: boolean // work the agent started by itself (buyer research, searches), not the user
}

const MAX = 40
const TURN_MAX_MS = 6 * 60_000 // the API gives up on a chat turn after 5 minutes
const key = () => `ct.activity.${loginEmail() ?? "anon"}`
const load = (): Activity[] => { try { return JSON.parse(localStorage.getItem(key()) ?? "[]") } catch { return [] } }
let items: Activity[] = load()
let loadedFor = key()
const listeners = new Set<() => void>()

function save(next: Activity[]) {
  items = next.slice(0, MAX)
  try { localStorage.setItem(key(), JSON.stringify(items)) } catch { /* full or private mode: in memory only */ }
  for (const l of listeners) l()
}
function current() {
  if (loadedFor !== key()) { loadedFor = key(); items = load() } // another login in this tab
  return items
}
const find = (id: string) => current().find((a) => a.id === id)
export const isLive = (a: Activity) => a.status === "working" || a.status === "waiting"

export function upsert(id: string, patch: Partial<Activity> & Pick<Activity, "kind">) {
  const list = current(), old = list.find((a) => a.id === id)
  const merged: Activity = old ? { ...old, ...patch } : { id, follow: `${patch.kind}:${id}`, status: "working", started: new Date().toISOString(), read: false, ...patch }
  save([merged, ...list.filter((a) => a.id !== id)].sort((a, b) => b.started.localeCompare(a.started)))
}

export const markAllRead = () => { if (current().some((a) => !a.read)) save(current().map((a) => ({ ...a, read: true }))) }
export const clearFinished = () => save(current().filter(isLive))

/** Opens the notification center (components/AgentCenter.tsx). */
export const openCenter = () => window.dispatchEvent(new Event("agent-center"))

/** A chat turn ended. Once only: the HTTP reply and the stream both say so, whichever comes first wins. */
export function finish(id: string, status: "done" | "failed", text?: string) {
  const a = find(id)
  if (!a || !isLive(a)) return
  const files = [...new Set(eventsOf(a.follow).flatMap((e) => e.file ? [e.file] : []))]
  // The answer shows on the page the user is looking at: no toast, nothing unread.
  const here = !!a.ref && document.visibilityState === "visible" && window.location.hash === a.href
  upsert(id, {
    kind: a.kind, status, ended: new Date().toISOString(), read: here, ...(files.length ? { files } : {}),
    ...(status === "done" ? { reply: text ?? a.reply ?? "Done." } : { error: text ?? a.error ?? "The agent stopped before it answered." }),
  })
  if (here) return
  const title = a.title ?? "The agent"
  if (status === "done") toast.success(title, { description: "The agent is done.", action: { label: "Show", onClick: openCenter } })
  else toast.error(title, { description: text ?? "The agent stopped before it answered.", action: { label: "Show", onClick: openCenter } })
}

const STATUS: Record<string, ActivityStatus> = { running: "working", waiting: "waiting", done: "done", failed: "failed" }
const HREF: Record<string, (t: string) => string> = {
  apply: (t) => `#/tenders/${t}/application`, submit: (t) => `#/tenders/${t}/application`, research: (t) => `#/tenders/${t}?view=people`,
}
const NO_TENDER_HREF: Record<string, string> = { triage: "#/settings" } // the Monitors card shows what a triage run checked
const BACKGROUND = new Set(["research", "search", "triage"])
type Run = { status: string; summary?: string; errors?: string[] }

/** A run ended: its own summary or error from the API, which the stream doesn't carry. */
async function fillRun(id: string) {
  try {
    const r = await api<Run>(`/v1/agent/runs/${encodeURIComponent(id)}`)
    const a = find(id)
    if (!a) return
    const status = STATUS[r.status] ?? a.status
    upsert(id, { kind: "run", status, ...(r.summary ? { reply: r.summary } : {}), ...(r.errors?.length ? { error: r.errors[0] } : {}),
      ...(isLive(a) && !["working", "waiting"].includes(status) ? { ended: new Date().toISOString() } : {}) })
  } catch (e) {
    if (e instanceof ApiError && e.status === 404 && isLive(find(id) ?? { status: "done" } as Activity))
      upsert(id, { kind: "run", status: "failed", ended: new Date().toISOString(), error: "Lost: the agent restarted during this run. Start it again." })
  }
}

watchStatus((e: LiveEvent) => {
  // Chat turns: only those started in this browser (others are WhatsApp chats or other people's tabs).
  if (e.turn) {
    const a = find(e.turn)
    if (!a) return
    if (e.kind === "reply" && isLive(a)) upsert(a.id, { kind: "turn", reply: e.text })
    if (e.kind === "status" && (e.text === "done" || e.text === "failed")) finish(a.id, e.text, e.text === "done" ? find(a.id)?.reply : undefined)
    return
  }
  if (!e.run || !e.job || e.kind !== "status") return
  const status = STATUS[e.text] ?? "working", ended = status === "done" || status === "failed"
  const old = find(e.run)
  if (old && old.status === status) return
  if (old && !isLive(old) && e.replay) return // the history repeats an older status: what we have is newer
  upsert(e.run, {
    kind: "run", job: e.job, background: BACKGROUND.has(e.job), ...(e.tender ? { tender: e.tender, href: HREF[e.job]?.(e.tender) } : { href: NO_TENDER_HREF[e.job] ?? "#/" }),
    status, ...(old ? {} : { started: e.at }), ...(ended ? { ended: e.at } : {}),
    // A change seen live wants attention (not background work); a run first seen in the history doesn't.
    read: e.replay || BACKGROUND.has(e.job) ? (old?.read ?? true) : status === "working" && !!old?.read,
  })
  if (ended || e.replay) void fillRun(e.run)
})

/** Checks what the stream may have missed (socket down, agent restarted): every unfinished run with the API, every
 *  unfinished turn against its time limit. */
async function reconcile() {
  for (const a of current().filter(isLive)) {
    if (a.kind === "run") await fillRun(a.id)
    else if (Date.now() - Date.parse(a.started) > TURN_MAX_MS) finish(a.id, "failed", "No answer: the agent may have restarted. Ask again.")
  }
}
onReady(() => void reconcile())
window.setInterval(() => { if (document.visibilityState === "visible" && current().some(isLive)) void reconcile() }, 60_000)

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
window.addEventListener("storage", (e) => { if (e.key === key()) { items = load(); for (const l of listeners) l() } })

export function useActivity() {
  return useSyncExternalStore(subscribe, current)
}
