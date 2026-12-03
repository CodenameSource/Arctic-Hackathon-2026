import { useEffect, useRef, useState } from "react"
import { api } from "./api"
import { isLive, useRun } from "./runs"
import type { StoredBuyerMap, Outreach } from "../../agent/buyer-map.ts"

type MapData = { map: StoredBuyerMap | null; outreach: Outreach; canResearch: boolean }
type Action = "start" | "sent" | "pause" | "resume"
export const partnersLink = (id: string) => `#/tenders/${id}/partners`
const pathFor = (id: string) => `/v1/tenders/${encodeURIComponent(id)}/buyer-map`
const startResearch = (id: string, ifMissing = false) => api<{ run: { id: string } | null }>(
  `${pathFor(id)}/research${ifMissing ? "?if_missing=1" : ""}`, { method: "POST" },
)
const message = (e: unknown) => e instanceof Error ? e.message : "Something went wrong. Try again."
/** A dropped connection ("Failed to fetch") is retried a few times before the map shows an error. */
async function load(path: string): Promise<MapData> {
  for (let i = 0; ; i++) {
    try { return await api<MapData>(path) } catch (e) {
      if (i >= 3 || !(e instanceof TypeError)) throw e
      await new Promise((r) => setTimeout(r, 600 * 2 ** i))
    }
  }
}

export function useBuyerMap(id: string | undefined) {
  const [data, setData] = useState<MapData>()
  const [loadError, setLoadError] = useState("")
  const [error, setError] = useState("")
  const [starting, setStarting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [version, setVersion] = useState(0)
  const autoAttempted = useRef(false)
  const key = `buyer-map-run:${id}`
  const [runId, setRunId] = useState(() => sessionStorage.getItem(key) ?? undefined)
  const { run, lost, refresh } = useRun(runId, 2500)
  const complete = run?.status === "done"
  const reload = () => setVersion((n) => n + 1)

  useEffect(() => {
    if (!id) return
    let stale = false
    load(pathFor(id)).then(async (result) => {
      if (stale) return
      setData(result)
      setLoadError("")
      if (result.map || !result.canResearch || autoAttempted.current || sessionStorage.getItem(key)) return
      autoAttempted.current = true
      setStarting(true)
      try {
        const { run } = await startResearch(id, true)
        if (stale) return
        if (run) {
          sessionStorage.setItem(key, run.id)
          setRunId(run.id)
        } else setVersion((n) => n + 1)
      } catch (e) { if (!stale) setError(message(e)) }
      finally { if (!stale) setStarting(false) }
    }, (e) => { if (!stale) setLoadError(message(e)) })
    return () => { stale = true }
  }, [id, key, version, complete])

  // Back on the tab after an error: try again by itself.
  useEffect(() => {
    if (!loadError) return
    const again = () => setVersion((n) => n + 1)
    window.addEventListener("focus", again)
    return () => window.removeEventListener("focus", again)
  }, [loadError])

  useEffect(() => {
    if (complete || run?.status === "failed" || lost === "gone") sessionStorage.removeItem(key)
  }, [key, complete, lost, run?.status])

  async function research() {
    if (!id || starting) return
    setStarting(true)
    setError("")
    try {
      const { run } = await startResearch(id)
      if (run) {
        sessionStorage.setItem(key, run.id)
        setRunId(run.id)
        refresh()
      }
    } catch (e) { setError(message(e)) }
    finally { setStarting(false) }
  }

  async function changeOutreach(personId: string, action: Action) {
    if (!id || saving) return
    setSaving(true)
    setError("")
    try {
      const { outreach } = await api<{ outreach: Outreach }>(`${pathFor(id)}/outreach`, { json: { personId, action } })
      setData((current) => current && { ...current, outreach })
    } catch (e) { setError(message(e)) }
    finally { setSaving(false) }
  }

  const researching = starting || (!!runId && !lost && (!run || isLive(run)))
  return {
    map: data?.map, outreach: data?.outreach, error, loadError, researching, saving, research, reload, changeOutreach,
    researchError: lost === "gone" ? "The research run is no longer available."
      : lost === "offline" ? "Can’t check research progress. Try again to reconnect."
      : run?.status === "failed" ? "Research didn’t finish. Try again." : "",
  }
}
