/* What the org agent is doing right now, from GET /v1/stream (a WebSocket, api/live.ts): the steps, thinking and text of
   a run or a chat turn, and a nudge when a run's status changes. One socket for the app, opened by the first view that
   follows something and reconnected with backoff. Without it (no Redis on the server, offline) views keep polling. */
import { useEffect, useSyncExternalStore } from "react"
import { apiBase, bearer, loggedIn } from "./api"

export type LiveEvent = {
  id?: string; run?: string; turn?: string
  kind: "status" | "step" | "thinking" | "text" | "log" | "reply"
  text: string; block?: string; at: string
  job?: string; tender?: string // status events: what the run is
  file?: string // a step that writes a file: its path
  replay?: boolean // from the history sent on connect, not new
}
/** One line of a feed: a step or progress line, or a whole thinking or text block put back together. */
export type FeedItem = { kind: LiveEvent["kind"]; text: string; at: string }

const MAX_PER_KEY = 400
const events = new Map<string, LiveEvent[]>() // "run:<id>" or "turn:<id>" → its events, oldest first
const seen = new Set<string>() // stream ids: the history after a reconnect repeats what we have
const listeners = new Set<() => void>()
const watchers = new Set<(e: LiveEvent) => void>() // status and reply events
const readyWatchers = new Set<() => void>()
let socket: WebSocket | null = null, connected = false, failures = 0, timer = 0, users = 0
let version = 0 // bumps on every change, so useSyncExternalStore sees one

const changed = () => { version++; for (const l of listeners) l() }

function add(e: LiveEvent) {
  if (e.id) { if (seen.has(e.id)) return; seen.add(e.id) }
  if (e.kind === "status" || e.kind === "reply") for (const w of watchers) w(e)
  for (const key of [e.run && `run:${e.run}`, e.turn && `turn:${e.turn}`]) {
    if (!key) continue
    const list = events.get(key) ?? []
    list.push(e)
    events.set(key, list.length > MAX_PER_KEY ? list.slice(-MAX_PER_KEY) : list)
  }
  changed()
}

function connect() {
  window.clearTimeout(timer)
  if (socket || !loggedIn() || !users) return
  const ws = new WebSocket(`${apiBase().replace(/^http/, "ws")}/v1/stream`)
  socket = ws
  ws.onopen = () => void bearer().then((token) => token ? ws.send(JSON.stringify({ type: "auth", token })) : ws.close())
  ws.onmessage = (m) => {
    let d: { type?: string } & LiveEvent
    try { d = JSON.parse(String(m.data)) } catch { return }
    if (d.type === "ready") { connected = true; failures = 0; changed(); for (const w of readyWatchers) w() }
    else if (d.type === "event") add(d)
  }
  ws.onclose = () => {
    if (socket !== ws) return
    socket = null
    if (connected) { connected = false; changed() }
    // A server without Redis answers 503 at once: back off to a few minutes, the views poll meanwhile.
    timer = window.setTimeout(connect, Math.min(1000 * 2 ** failures++, 180_000))
  }
}

/** Calls `fn` on every status and reply event (any run or turn), until the returned function is called. */
export function watchStatus(fn: (e: LiveEvent) => void): () => void {
  watchers.add(fn)
  return () => { watchers.delete(fn) }
}
/** Calls `fn` each time the socket is (re)connected: events may have been missed meanwhile. */
export function onReady(fn: () => void) { readyWatchers.add(fn) }

/** Keeps the socket open while a view needs it. */
export function useSocket() {
  useEffect(() => {
    users++
    connect()
    const wake = () => document.visibilityState === "visible" && connect()
    document.addEventListener("visibilitychange", wake)
    return () => { users--; document.removeEventListener("visibilitychange", wake) }
  }, [])
}

/** The events received so far for `run:<id>` or `turn:<id>`. */
export const eventsOf = (key: string): LiveEvent[] => events.get(key) ?? []

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
const EMPTY: LiveEvent[] = []

/** The live events of `run:<id>` or `turn:<id>`, and whether the socket is up. */
export function useLive(key: string | undefined) {
  useSocket()
  useSyncExternalStore(subscribe, () => version)
  return { events: (key && events.get(key)) || EMPTY, connected }
}

/** Calls `fn` when the run's status changes (started, waiting for the user, done), so a poller can read it at once. */
export function useRunStatus(run: string | undefined, fn: () => void) {
  useSocket()
  useEffect(() => {
    if (!run) return
    const w = (e: LiveEvent) => { if (e.run === run && e.kind === "status") fn() }
    watchers.add(w)
    return () => { watchers.delete(w) }
  }, [run, fn])
}

/** Events as lines to show: chunks of a block joined, status events left out (the views show the status themselves). */
export function feed(list: LiveEvent[]): FeedItem[] {
  const out: (FeedItem & { block?: string })[] = []
  for (const e of list) {
    if (e.kind === "status") continue
    const last = out[out.length - 1]
    if (e.block && last?.block === e.block) last.text += e.text
    else out.push({ kind: e.kind, text: e.text, at: e.at, block: e.block })
  }
  return out
}

/** Sends a chat turn's id with it, so its live events can be followed before the reply arrives. */
export const newTurn = () => crypto.randomUUID()
