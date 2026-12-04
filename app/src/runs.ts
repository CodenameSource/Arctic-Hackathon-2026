/* Org agent runs (GET /v1/agent/runs/{id}), polled while they run or wait for the user. */
import { useCallback, useEffect, useRef, useState } from "react"
import { api, ApiError } from "./api"
import { useRunStatus } from "./live"

/** An open question of a submit run. A `secret` answer (password, code) is never kept by the page. */
export type Question = { id: string; text: string; kind: "login" | "code" | "yesno" | "confirm" | "info"; secret: boolean }
export type Run = {
  id: string; job?: string; tender?: string; status: "running" | "waiting" | "done" | "failed"
  question?: Question | null; log?: string[]; errors?: string[]
}
/** gone: the agent doesn't know the run (it restarted). offline: the agent or the API can't be reached. */
export type Lost = "gone" | "offline"
export const isLive = (r: Run | null | undefined) => r?.status === "running" || r?.status === "waiting"
export const runPath = (id: string) => `/v1/agent/runs/${encodeURIComponent(id)}`

/** Polls every `every` ms while the run is live, and at once when the live socket says its status changed. Offline after it was live: tries again every 10 s. onEnd: when a run seen live ends. */
export function useRun(id: string | undefined, every: number, onEnd?: () => void) {
  const [state, setState] = useState<{ id: string; run: Run | null; lost: Lost | null }>()
  const [tick, setTick] = useState(0)
  const end = useRef(onEnd)
  const seen = useRef<string | null>(null)
  useEffect(() => { end.current = onEnd })
  useEffect(() => {
    if (!id) return
    let stop = false, timer = 0
    const poll = () => api<Run>(runPath(id)).then((run) => {
      if (stop) return
      setState({ id, run, lost: null })
      if (isLive(run)) { seen.current = id; timer = window.setTimeout(poll, every) }
      else if (seen.current === id) { seen.current = null; end.current?.() }
    }, (e) => {
      if (stop) return
      const gone = e instanceof ApiError && e.status === 404
      setState((s) => ({ id, run: s?.id === id ? s.run : null, lost: gone ? "gone" : "offline" }))
      if (!gone && seen.current === id) timer = window.setTimeout(poll, 10_000)
    })
    void poll()
    return () => { stop = true; window.clearTimeout(timer) }
  }, [id, every, tick])
  const refresh = useCallback(() => setTick((t) => t + 1), [])
  useRunStatus(id, refresh)
  const s = state?.id === id ? state : undefined
  return { run: s?.run ?? null, lost: s?.lost ?? null, refresh }
}
